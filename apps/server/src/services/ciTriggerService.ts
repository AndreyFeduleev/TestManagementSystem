import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import type { Database } from '../db/types.js';
class CiTriggerError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}
import { decryptSecret, encryptSecret, resolveMasterKey } from './cryptoService.js';

export const CiEnvironmentSchema = z.object({
  name: z.string().trim().min(1).max(64),
  label: z.string().trim().max(128).optional(),
  baseUrl: z.string().trim().max(500).optional(),
});

export type CiEnvironment = z.infer<typeof CiEnvironmentSchema>;

export const CiTriggerConfigInputSchema = z.object({
  provider: z.enum(['gitlab', 'github']),
  baseUrl: z.string().trim().max(500).optional().nullable(),
  repository: z.string().trim().min(1).max(255),
  workflowId: z.string().trim().max(255).optional().nullable(),
  defaultRef: z.string().trim().min(1).max(128).default('main'),
  environments: z.array(CiEnvironmentSchema).max(32).default([]),
  token: z.string().trim().max(500).optional().nullable(),
});

export type CiTriggerConfigInput = z.infer<typeof CiTriggerConfigInputSchema>;

export const CiTriggerRunInputSchema = z.object({
  environment: z.string().trim().min(1).max(64),
  ref: z.string().trim().min(1).max(128).optional(),
  linkedRunId: z.string().trim().min(1).optional().nullable(),
  testIds: z.array(z.string().trim().min(1)).max(500).optional(),
});

export type CiTriggerRunInput = z.infer<typeof CiTriggerRunInputSchema>;

export interface PublicCiTriggerConfig {
  projectId: string;
  provider: 'gitlab' | 'github';
  baseUrl: string | null;
  repository: string;
  workflowId: string | null;
  defaultRef: string;
  environments: CiEnvironment[];
  hasToken: boolean;
  updatedAt: string;
}

export interface CiTriggerResult {
  provider: 'gitlab' | 'github';
  environment: string;
  ref: string;
  externalRunId: string | null;
  externalUrl: string | null;
}

function parseEnvironments(raw: string): CiEnvironment[] {
  try {
    const parsed = JSON.parse(raw);
    return z.array(CiEnvironmentSchema).parse(parsed);
  } catch {
    return [];
  }
}

export async function getCiTriggerConfig(
  db: Kysely<Database>,
  projectId: string,
): Promise<PublicCiTriggerConfig | null> {
  const row = await db
    .selectFrom('project_ci_trigger_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  if (!row) return null;

  return {
    projectId: row.project_id,
    provider: row.provider,
    baseUrl: row.base_url,
    repository: row.repository,
    workflowId: row.workflow_id,
    defaultRef: row.default_ref,
    environments: parseEnvironments(row.environments_json),
    hasToken: Boolean(row.encrypted_token),
    updatedAt: row.updated_at,
  };
}

export async function saveCiTriggerConfig(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  userId: string | null,
  input: CiTriggerConfigInput,
): Promise<PublicCiTriggerConfig> {
  if (input.provider === 'github' && !input.workflowId?.trim()) {
    throw new CiTriggerError(400, 'VALIDATION_ERROR', 'workflowId is required for GitHub Actions');
  }

  const existing = await db
    .selectFrom('project_ci_trigger_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  let encryptedToken = existing?.encrypted_token ?? null;
  if (input.token !== undefined) {
    const trimmed = input.token?.trim() ?? '';
    encryptedToken = trimmed ? encryptSecret(trimmed, resolveMasterKey(config)) : null;
  }

  const now = new Date().toISOString();
  const baseUrl = input.baseUrl?.trim() ? input.baseUrl.trim().replace(/\/+$/, '') : null;
  const workflowId = input.workflowId?.trim() || null;
  const environmentsJson = JSON.stringify(input.environments ?? []);

  if (existing) {
    await db
      .updateTable('project_ci_trigger_configs')
      .set({
        provider: input.provider,
        base_url: baseUrl,
        repository: input.repository.trim(),
        workflow_id: workflowId,
        default_ref: input.defaultRef.trim(),
        environments_json: environmentsJson,
        encrypted_token: encryptedToken,
        updated_by_user_id: userId,
        updated_at: now,
      })
      .where('project_id', '=', projectId)
      .execute();
  } else {
    await db
      .insertInto('project_ci_trigger_configs')
      .values({
        project_id: projectId,
        provider: input.provider,
        base_url: baseUrl,
        repository: input.repository.trim(),
        workflow_id: workflowId,
        default_ref: input.defaultRef.trim(),
        environments_json: environmentsJson,
        encrypted_token: encryptedToken,
        token_iv: null,
        token_auth_tag: null,
        updated_by_user_id: userId,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  return (await getCiTriggerConfig(db, projectId))!;
}

export async function deleteCiTriggerConfig(db: Kysely<Database>, projectId: string): Promise<void> {
  await db.deleteFrom('project_ci_trigger_configs').where('project_id', '=', projectId).execute();
}

export async function triggerCiRun(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  input: CiTriggerRunInput,
  fetchFn: typeof fetch = fetch,
): Promise<CiTriggerResult> {
  const row = await db
    .selectFrom('project_ci_trigger_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  if (!row) {
    throw new CiTriggerError(404, 'CI_TRIGGER_NOT_CONFIGURED', 'CI trigger is not configured for this project');
  }
  if (!row.encrypted_token) {
    throw new CiTriggerError(400, 'CI_TRIGGER_TOKEN_MISSING', 'CI trigger token is not configured');
  }

  const token = decryptSecret(row.encrypted_token, resolveMasterKey(config));
  const ref = input.ref?.trim() || row.default_ref || 'main';
  const environments = parseEnvironments(row.environments_json);
  const matchedEnv = environments.find((e) => e.name === input.environment);
  const testIdsCsv = input.testIds?.length ? input.testIds.join(',') : '';

  if (row.provider === 'gitlab') {
    const baseUrl = (row.base_url || 'https://gitlab.com').replace(/\/+$/, '');
    const encodedProject = encodeURIComponent(row.repository);
    const url = `${baseUrl}/api/v4/projects/${encodedProject}/trigger/pipeline`;

    const form = new URLSearchParams();
    form.set('token', token);
    form.set('ref', ref);
    form.set('variables[TARGET_ENV]', input.environment);
    if (matchedEnv?.baseUrl) {
      form.set('variables[TARGET_BASE_URL]', matchedEnv.baseUrl);
    }
    if (input.linkedRunId) {
      form.set('variables[TMS_RUN_ID]', input.linkedRunId);
    }
    if (testIdsCsv) {
      form.set('variables[TEST_IDS]', testIdsCsv);
    }

    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new CiTriggerError(502, 'GITLAB_TRIGGER_FAILED', `GitLab trigger failed (${res.status}): ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as { id?: number | string; web_url?: string };
    return {
      provider: 'gitlab',
      environment: input.environment,
      ref,
      externalRunId: data.id !== undefined ? String(data.id) : null,
      externalUrl: data.web_url ?? null,
    };
  }

  // GitHub Actions workflow_dispatch
  const baseUrl = (row.base_url || 'https://api.github.com').replace(/\/+$/, '');
  const workflowId = row.workflow_id;
  if (!workflowId) {
    throw new CiTriggerError(400, 'VALIDATION_ERROR', 'workflowId is required for GitHub Actions');
  }

  const url = `${baseUrl}/repos/${row.repository}/actions/workflows/${encodeURIComponent(workflowId)}/dispatches`;
  const inputs: Record<string, string> = {
    target_env: input.environment,
  };
  if (matchedEnv?.baseUrl) {
    inputs.target_base_url = matchedEnv.baseUrl;
  }
  if (input.linkedRunId) {
    inputs.tms_run_id = input.linkedRunId;
  }
  if (testIdsCsv) {
    inputs.test_ids = testIdsCsv;
  }

  const res = await fetchFn(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ ref, inputs }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new CiTriggerError(502, 'GITHUB_TRIGGER_FAILED', `GitHub workflow_dispatch failed (${res.status}): ${body.slice(0, 200)}`);
  }

  return {
    provider: 'github',
    environment: input.environment,
    ref,
    externalRunId: null,
    externalUrl: `https://github.com/${row.repository}/actions/workflows/${encodeURIComponent(workflowId)}`,
  };
}
