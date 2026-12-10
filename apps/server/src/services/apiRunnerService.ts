import { randomUUID } from 'node:crypto';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/types.js';
import { decryptSecret, encryptSecret, resolveMasterKey } from './cryptoService.js';
import { ServiceHttpError } from './repositoryService.js';
import { validateTrackerBaseUrl } from './trackerSecurity.js';

export const HttpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']);

export const ApiSpecInputSchema = z.object({
  method: HttpMethodSchema.default('GET'),
  pathOrUrl: z.string().trim().min(1).max(2000),
  headers: z.record(z.string(), z.string()).default({}),
  body: z.string().max(100_000).nullable().optional(),
  expectedStatus: z.number().int().min(100).max(599).default(200),
  expectedBodyContains: z.string().max(1000).nullable().optional(),
  timeoutMs: z.number().int().min(100).max(60_000).default(10_000),
});

export type ApiSpecInput = z.infer<typeof ApiSpecInputSchema>;

export interface ApiSpecRecord {
  itemId: string;
  method: z.infer<typeof HttpMethodSchema>;
  pathOrUrl: string;
  headers: Record<string, string>;
  body: string | null;
  expectedStatus: number;
  expectedBodyContains: string | null;
  timeoutMs: number;
  updatedAt: string;
}

export interface ApiCheckExecutionResult {
  itemId: string;
  status: 'passed' | 'failed';
  statusCode: number | null;
  durationMs: number;
  message: string;
}

export interface RunApiChecksSummary {
  runId: string;
  environment: string;
  total: number;
  passed: number;
  failed: number;
  results: ApiCheckExecutionResult[];
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.\d+\.\d+\.\d+$/,
  /^10\.\d+\.\d+\.\d+$/,
  /^192\.168\.\d+\.\d+$/,
  /^169\.254\.\d+\.\d+$/,
  /^172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+$/,
  /^::1$/,
  /^\[::1\]$/,
];

export function resolveTargetUrl(
  pathOrUrl: string,
  envBaseUrl: string | null | undefined,
  allowedHostsCsv: string,
): string {
  const trimmed = pathOrUrl.trim();
  let fullUrl: string;

  if (/^https?:\/\//i.test(trimmed)) {
    fullUrl = trimmed;
  } else {
    if (!envBaseUrl) {
      throw new ServiceHttpError(
        400,
        `Relative path '${trimmed}' requires an environment baseUrl`,
      );
    }
    const base = envBaseUrl.trim().replace(/\/+$/, '');
    const rel = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    fullUrl = `${base}${rel}`;
  }

  // Reuse allowlist validation when INTEGRATION_ALLOWED_HOSTS is configured
  validateTrackerBaseUrl(fullUrl, allowedHostsCsv);

  // If no explicit allowlist is set, still block obvious SSRF targets
  if (!allowedHostsCsv.trim()) {
    const parsed = new URL(fullUrl);
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
      throw new ServiceHttpError(
        400,
        `Host '${parsed.hostname}' is blocked by SSRF protection (add to INTEGRATION_ALLOWED_HOSTS to allow)`,
      );
    }
  }

  return fullUrl;
}

export async function executeApiCheck(
  spec: Pick<
    ApiSpecRecord,
    'itemId' | 'method' | 'pathOrUrl' | 'headers' | 'body' | 'expectedStatus' | 'expectedBodyContains' | 'timeoutMs'
  >,
  envBaseUrl: string | null | undefined,
  envSecretHeaders: Record<string, string>,
  allowedHostsCsv: string,
): Promise<ApiCheckExecutionResult> {
  const startedAt = Date.now();
  try {
    const targetUrl = resolveTargetUrl(spec.pathOrUrl, envBaseUrl, allowedHostsCsv);
    const mergedHeaders: Record<string, string> = {
      ...spec.headers,
      ...envSecretHeaders,
    };

    const hasBody = spec.method !== 'GET' && spec.method !== 'HEAD' && spec.body != null;
    const response = await fetch(targetUrl, {
      method: spec.method,
      headers: mergedHeaders,
      body: hasBody ? spec.body! : undefined,
      signal: AbortSignal.timeout(spec.timeoutMs),
    });

    const durationMs = Date.now() - startedAt;
    const responseText = await response.text();
    const snippet = responseText.slice(0, 300);

    if (response.status !== spec.expectedStatus) {
      return {
        itemId: spec.itemId,
        status: 'failed',
        statusCode: response.status,
        durationMs,
        message: `HTTP ${response.status} (expected ${spec.expectedStatus}) in ${durationMs}ms. Body: ${snippet}`,
      };
    }

    if (spec.expectedBodyContains && !responseText.includes(spec.expectedBodyContains)) {
      return {
        itemId: spec.itemId,
        status: 'failed',
        statusCode: response.status,
        durationMs,
        message: `HTTP ${response.status} in ${durationMs}ms, but body missing '${spec.expectedBodyContains}'`,
      };
    }

    return {
      itemId: spec.itemId,
      status: 'passed',
      statusCode: response.status,
      durationMs,
      message: `HTTP ${response.status} in ${durationMs}ms`,
    };
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const msg = error instanceof Error ? error.message : String(error);
    return {
      itemId: spec.itemId,
      status: 'failed',
      statusCode: null,
      durationMs,
      message: `Request failed in ${durationMs}ms: ${msg}`,
    };
  }
}

export async function upsertTestItemApiSpec(
  db: Kysely<Database>,
  itemId: string,
  input: ApiSpecInput,
): Promise<ApiSpecRecord> {
  const parsed = ApiSpecInputSchema.parse(input);
  const now = new Date().toISOString();
  const headersJson = JSON.stringify(parsed.headers);

  const existing = await db
    .selectFrom('test_item_api_specs')
    .select('item_id')
    .where('item_id', '=', itemId)
    .executeTakeFirst();

  if (existing) {
    await db
      .updateTable('test_item_api_specs')
      .set({
        method: parsed.method,
        path_or_url: parsed.pathOrUrl,
        headers_json: headersJson,
        body: parsed.body ?? null,
        expected_status: parsed.expectedStatus,
        expected_body_contains: parsed.expectedBodyContains ?? null,
        timeout_ms: parsed.timeoutMs,
        updated_at: now,
      })
      .where('item_id', '=', itemId)
      .execute();
  } else {
    await db
      .insertInto('test_item_api_specs')
      .values({
        item_id: itemId,
        method: parsed.method,
        path_or_url: parsed.pathOrUrl,
        headers_json: headersJson,
        body: parsed.body ?? null,
        expected_status: parsed.expectedStatus,
        expected_body_contains: parsed.expectedBodyContains ?? null,
        timeout_ms: parsed.timeoutMs,
        updated_at: now,
      })
      .execute();
  }

  return {
    itemId,
    method: parsed.method,
    pathOrUrl: parsed.pathOrUrl,
    headers: parsed.headers,
    body: parsed.body ?? null,
    expectedStatus: parsed.expectedStatus,
    expectedBodyContains: parsed.expectedBodyContains ?? null,
    timeoutMs: parsed.timeoutMs,
    updatedAt: now,
  };
}

export async function getTestItemApiSpec(
  db: Kysely<Database>,
  itemId: string,
): Promise<ApiSpecRecord | null> {
  const row = await db
    .selectFrom('test_item_api_specs')
    .selectAll()
    .where('item_id', '=', itemId)
    .executeTakeFirst();

  if (!row) return null;

  let headers: Record<string, string> = {};
  try {
    headers = JSON.parse(row.headers_json) as Record<string, string>;
  } catch {
    headers = {};
  }

  return {
    itemId: row.item_id,
    method: HttpMethodSchema.parse(row.method),
    pathOrUrl: row.path_or_url,
    headers,
    body: row.body,
    expectedStatus: row.expected_status,
    expectedBodyContains: row.expected_body_contains,
    timeoutMs: row.timeout_ms,
    updatedAt: row.updated_at,
  };
}

export async function upsertProjectEnvSecrets(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  environmentName: string,
  headers: Record<string, string>,
): Promise<void> {
  const masterKey = resolveMasterKey(config);
  const encrypted = encryptSecret(JSON.stringify(headers), masterKey);
  const now = new Date().toISOString();

  const existing = await db
    .selectFrom('project_env_secrets')
    .select('id')
    .where('project_id', '=', projectId)
    .where('environment_name', '=', environmentName)
    .executeTakeFirst();

  if (existing) {
    await db
      .updateTable('project_env_secrets')
      .set({
        encrypted_headers: encrypted,
        headers_iv: '',
        headers_auth_tag: '',
        updated_at: now,
      })
      .where('id', '=', existing.id)
      .execute();
  } else {
    await db
      .insertInto('project_env_secrets')
      .values({
        id: randomUUID(),
        project_id: projectId,
        environment_name: environmentName,
        encrypted_headers: encrypted,
        headers_iv: '',
        headers_auth_tag: '',
        updated_at: now,
      })
      .execute();
  }
}

export async function getProjectEnvSecretHeaders(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  environmentName: string,
): Promise<Record<string, string>> {
  const row = await db
    .selectFrom('project_env_secrets')
    .selectAll()
    .where('project_id', '=', projectId)
    .where('environment_name', '=', environmentName)
    .executeTakeFirst();

  if (!row) return {};

  const masterKey = resolveMasterKey(config);
  const decrypted = decryptSecret(row.encrypted_headers, masterKey);
  return JSON.parse(decrypted) as Record<string, string>;
}

export async function runApiChecksForRun(
  db: Kysely<Database>,
  config: AppConfig,
  runId: string,
  environmentName: string,
  itemIds?: string[],
): Promise<RunApiChecksSummary> {
  const run = await db
    .selectFrom('test_runs')
    .select(['id', 'project_id'])
    .where('id', '=', runId)
    .executeTakeFirst();

  if (!run) {
    throw new ServiceHttpError(404, 'Run not found');
  }

  // Resolve environment baseUrl from project_ci_trigger_configs if configured
  let envBaseUrl: string | null = null;
  const ciConfig = await db
    .selectFrom('project_ci_trigger_configs')
    .select('environments_json')
    .where('project_id', '=', run.project_id)
    .executeTakeFirst();

  if (ciConfig) {
    try {
      const envs = JSON.parse(ciConfig.environments_json) as Array<{ name: string; baseUrl?: string }>;
      const match = envs.find((e) => e.name === environmentName);
      if (match?.baseUrl) {
        envBaseUrl = match.baseUrl;
      }
    } catch {
      // ignore malformed json
    }
  }

  const secretHeaders = await getProjectEnvSecretHeaders(db, config, run.project_id, environmentName);

  let query = db
    .selectFrom('run_items as ri')
    .innerJoin('test_item_api_specs as spec', 'spec.item_id', 'ri.test_item_id')
    .select([
      'ri.id as run_item_id',
      'ri.test_item_id as item_id',
      'spec.method',
      'spec.path_or_url',
      'spec.headers_json',
      'spec.body',
      'spec.expected_status',
      'spec.expected_body_contains',
      'spec.timeout_ms',
    ])
    .where('ri.run_id', '=', runId);

  if (itemIds && itemIds.length > 0) {
    query = query.where('ri.test_item_id', 'in', itemIds);
  }

  const rows = await query.execute();
  const results: ApiCheckExecutionResult[] = [];
  const now = new Date().toISOString();

  // Execute with bounded concurrency (5)
  const concurrency = 5;
  for (let i = 0; i < rows.length; i += concurrency) {
    const batch = rows.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (row) => {
        let headers: Record<string, string> = {};
        try {
          headers = JSON.parse(row.headers_json) as Record<string, string>;
        } catch {
          headers = {};
        }

        const res = await executeApiCheck(
          {
            itemId: row.item_id!,
            method: HttpMethodSchema.parse(row.method),
            pathOrUrl: row.path_or_url,
            headers,
            body: row.body,
            expectedStatus: row.expected_status,
            expectedBodyContains: row.expected_body_contains,
            timeoutMs: row.timeout_ms,
          },
          envBaseUrl,
          secretHeaders,
          config.INTEGRATION_ALLOWED_HOSTS ?? '',
        );

        await db
          .updateTable('run_items')
          .set({
            status: res.status,
            actual_result: res.message,
            executed_at: now,
          })
          .where('id', '=', row.run_item_id)
          .execute();

        return res;
      }),
    );
    results.push(...batchResults);
  }

  const passed = results.filter((r) => r.status === 'passed').length;
  const failed = results.length - passed;

  return {
    runId,
    environment: environmentName,
    total: results.length,
    passed,
    failed,
    results,
  };
}
