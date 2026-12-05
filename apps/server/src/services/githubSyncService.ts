import zlib from 'node:zlib';
import type { Kysely } from 'kysely';
import type {
  AutomationRunSummary,
  GithubSyncConfigInput,
  GithubSyncResponse,
  ProjectGithubConfigSummary,
} from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { Database, ProjectGithubConfigsTable } from '../db/types.js';
import type { StorageAdapter } from '../storage/storageAdapter.js';
import { ingestAutomationRun } from './automationService.js';
import { decryptSecret, encryptSecret, resolveMasterKey } from './cryptoService.js';
import { ServiceHttpError } from './repositoryService.js';

const MAX_ZIP_ENTRY_BYTES = 15 * 1024 * 1024;

function maskTokenPreview(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 6) return '••••';
  return `${trimmed.slice(0, 6)}••••`;
}

function serializeGithubConfig(row: ProjectGithubConfigsTable): ProjectGithubConfigSummary {
  return {
    projectId: row.project_id,
    repoFullName: row.repo_full_name,
    workflowFile: row.workflow_file,
    branchFilter: row.branch_filter,
    artifactName: row.artifact_name,
    hasToken: Boolean(row.token_encrypted),
    tokenPreview: row.token_preview,
    autoMarkAutomated: row.auto_mark_automated === 1,
    lastSyncedAt: row.last_synced_at,
    lastSyncStatus: row.last_sync_status,
    lastSyncMessage: row.last_sync_message,
    updatedAt: row.updated_at,
  };
}

export async function getGithubSyncConfig(
  db: Kysely<Database>,
  projectId: string,
): Promise<ProjectGithubConfigSummary | null> {
  const row = await db
    .selectFrom('project_github_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  return row ? serializeGithubConfig(row) : null;
}

export async function saveGithubSyncConfig(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  userId: string | null,
  input: GithubSyncConfigInput,
): Promise<ProjectGithubConfigSummary> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const existing = await db
    .selectFrom('project_github_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  let tokenEncrypted = existing?.token_encrypted ?? null;
  let tokenPreview = existing?.token_preview ?? null;

  if (input.clearToken) {
    tokenEncrypted = null;
    tokenPreview = null;
  } else if (input.token && input.token.trim().length > 0) {
    const trimmed = input.token.trim();
    tokenEncrypted = encryptSecret(trimmed, resolveMasterKey(config));
    tokenPreview = maskTokenPreview(trimmed);
  }

  const now = new Date().toISOString();
  if (existing) {
    await db
      .updateTable('project_github_configs')
      .set({
        repo_full_name: input.repoFullName,
        workflow_file: input.workflowFile?.trim() || null,
        branch_filter: input.branchFilter?.trim() || null,
        artifact_name: input.artifactName.trim() || 'playwright-report',
        token_encrypted: tokenEncrypted,
        token_preview: tokenPreview,
        auto_mark_automated: input.autoMarkAutomated ? 1 : 0,
        updated_by: userId,
        updated_at: now,
      })
      .where('project_id', '=', projectId)
      .execute();
  } else {
    await db
      .insertInto('project_github_configs')
      .values({
        project_id: projectId,
        repo_full_name: input.repoFullName,
        workflow_file: input.workflowFile?.trim() || null,
        branch_filter: input.branchFilter?.trim() || null,
        artifact_name: input.artifactName.trim() || 'playwright-report',
        token_encrypted: tokenEncrypted,
        token_preview: tokenPreview,
        auto_mark_automated: input.autoMarkAutomated ? 1 : 0,
        last_synced_at: null,
        last_sync_status: null,
        last_sync_message: null,
        updated_by: userId,
        created_at: now,
        updated_at: now,
      })
      .execute();
  }

  const saved = await db
    .selectFrom('project_github_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirstOrThrow();
  return serializeGithubConfig(saved);
}

export async function deleteGithubSyncConfig(
  db: Kysely<Database>,
  projectId: string,
): Promise<void> {
  await db
    .deleteFrom('project_github_configs')
    .where('project_id', '=', projectId)
    .execute();
}

interface ParsedZipFile {
  name: string;
  data: Buffer;
}

function readZipEntries(zipBuffer: Buffer): ParsedZipFile[] {
  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return [];

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  const files: ParsedZipFile[] = [];

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cdOffset + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cdOffset) !== 0x02014b50) break;

    const method = zipBuffer.readUInt16LE(cdOffset + 10);
    const compressedSize = zipBuffer.readUInt32LE(cdOffset + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cdOffset + 24);
    const fileNameLen = zipBuffer.readUInt16LE(cdOffset + 28);
    const extraLen = zipBuffer.readUInt16LE(cdOffset + 30);
    const commentLen = zipBuffer.readUInt16LE(cdOffset + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cdOffset + 42);

    const fileName = zipBuffer
      .subarray(cdOffset + 46, cdOffset + 46 + fileNameLen)
      .toString('utf8');
    cdOffset += 46 + fileNameLen + extraLen + commentLen;

    if (
      fileName.endsWith('/') ||
      uncompressedSize > MAX_ZIP_ENTRY_BYTES ||
      compressedSize > MAX_ZIP_ENTRY_BYTES
    ) {
      continue;
    }

    if (localHeaderOffset + 30 > zipBuffer.length) continue;
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lfhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lfhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) continue;

    const raw = zipBuffer.subarray(dataStart, dataEnd);
    try {
      if (method === 0) {
        files.push({ name: fileName, data: Buffer.from(raw) });
      } else if (method === 8) {
        files.push({ name: fileName, data: zlib.inflateRawSync(raw) });
      }
    } catch {
      // Skip corrupted entry
    }
  }
  return files;
}

export interface ExtractedZipReport {
  playwrightReport?: Record<string, unknown>;
  junitXml?: string;
  allureResults?: Record<string, unknown>[];
}

export function extractReportFromZip(zipBuffer: Buffer): ExtractedZipReport | null {
  const allEntries = readZipEntries(zipBuffer);
  if (allEntries.length === 0) return null;

  // 1. Playwright JSON
  const jsonEntries = allEntries.filter((f) => f.name.toLowerCase().endsWith('.json'));
  jsonEntries.sort((a, b) => {
    const score = (n: string) =>
      /playwright/i.test(n) ? 0 : /report/i.test(n) ? 1 : 2;
    return score(a.name) - score(b.name);
  });

  const allureCollected: Record<string, unknown>[] = [];
  for (const entry of jsonEntries) {
    try {
      const parsed = JSON.parse(entry.data.toString('utf8')) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.suites)) {
          return { playwrightReport: obj };
        }
        if (
          entry.name.toLowerCase().endsWith('-result.json') &&
          typeof obj.name === 'string' &&
          typeof obj.status === 'string'
        ) {
          allureCollected.push(obj);
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  // 2. JUnit XML
  const xmlEntries = allEntries.filter((f) => f.name.toLowerCase().endsWith('.xml'));
  for (const entry of xmlEntries) {
    const text = entry.data.toString('utf8');
    if (/<testcase\b/i.test(text)) {
      return { junitXml: text };
    }
  }

  // 3. Allure JSON results
  if (allureCollected.length > 0) {
    return { allureResults: allureCollected };
  }

  return null;
}

export function extractPlaywrightJsonFromZip(
  zipBuffer: Buffer,
): Record<string, unknown> | null {
  return extractReportFromZip(zipBuffer)?.playwrightReport ?? null;
}

interface GithubWorkflowRun {
  id: number;
  name?: string;
  display_title?: string;
  run_number?: number;
  head_branch?: string | null;
  head_sha?: string | null;
  html_url: string;
  status?: string;
  conclusion?: string | null;
  artifacts_url?: string;
  run_started_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

interface GithubArtifact {
  id: number;
  name: string;
  expired: boolean;
  archive_download_url: string;
}

function mapGithubConclusion(conclusion: string | null | undefined) {
  if (conclusion === 'success') return 'passed' as const;
  if (conclusion === 'cancelled' || conclusion === 'skipped' || conclusion === 'neutral') {
    return 'skipped' as const;
  }
  if (conclusion === 'timed_out') return 'timed_out' as const;
  return 'failed' as const;
}

export async function syncGithubActionsRuns(
  db: Kysely<Database>,
  storage: StorageAdapter,
  config: AppConfig,
  projectId: string,
  opts: {
    limit?: number;
    linkedRunId?: string | null;
    fetchFn?: typeof fetch;
  } = {},
): Promise<GithubSyncResponse> {
  const cfg = await db
    .selectFrom('project_github_configs')
    .selectAll()
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  if (!cfg) {
    throw new ServiceHttpError(400, 'GitHub Actions sync is not configured for this project');
  }

  const fetchFn = opts.fetchFn ?? fetch;
  const limit = Math.min(Math.max(opts.limit ?? 5, 1), 20);
  const token = cfg.token_encrypted
    ? decryptSecret(cfg.token_encrypted, resolveMasterKey(config))
    : null;

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Testfed-TMS',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const baseApi = cfg.workflow_file
    ? `https://api.github.com/repos/${cfg.repo_full_name}/actions/workflows/${encodeURIComponent(cfg.workflow_file)}/runs`
    : `https://api.github.com/repos/${cfg.repo_full_name}/actions/runs`;
  const params = new URLSearchParams({
    per_page: String(limit),
    status: 'completed',
  });
  if (cfg.branch_filter) {
    params.set('branch', cfg.branch_filter);
  }
  const runsUrl = `${baseApi}?${params.toString()}`;

  const nowIso = new Date().toISOString();
  let ghRuns: GithubWorkflowRun[] = [];
  try {
    const res = await fetchFn(runsUrl, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const msg = `GitHub API HTTP ${res.status}${errText ? `: ${errText.slice(0, 180)}` : ''}`;
      await db
        .updateTable('project_github_configs')
        .set({ last_synced_at: nowIso, last_sync_status: 'error', last_sync_message: msg })
        .where('project_id', '=', projectId)
        .execute();
      throw new ServiceHttpError(502, msg);
    }
    const data = (await res.json()) as { workflow_runs?: GithubWorkflowRun[] };
    ghRuns = Array.isArray(data.workflow_runs) ? data.workflow_runs : [];
  } catch (err) {
    if (err instanceof ServiceHttpError) throw err;
    const msg = err instanceof Error ? err.message.slice(0, 200) : 'GitHub API request failed';
    await db
      .updateTable('project_github_configs')
      .set({ last_synced_at: nowIso, last_sync_status: 'error', last_sync_message: msg })
      .where('project_id', '=', projectId)
      .execute();
    throw new ServiceHttpError(502, msg);
  }

  const existingUrlsRows = await db
    .selectFrom('automation_runs')
    .select('build_url')
    .where('project_id', '=', projectId)
    .where('build_url', 'is not', null)
    .execute();
  const existingUrls = new Set(existingUrlsRows.map((r) => r.build_url).filter(Boolean));

  const newRuns = ghRuns.filter((r) => !existingUrls.has(r.html_url)).reverse();
  const skippedCount = ghRuns.length - newRuns.length;
  const importedRuns: AutomationRunSummary[] = [];

  for (const ghRun of newRuns) {
    let extractedReport: ExtractedZipReport | null = null;

    if (token && ghRun.artifacts_url) {
      try {
        const artRes = await fetchFn(ghRun.artifacts_url, {
          headers,
          signal: AbortSignal.timeout(15_000),
        });
        if (artRes.ok) {
          const artJson = (await artRes.json()) as { artifacts?: GithubArtifact[] };
          const artifacts = (artJson.artifacts ?? []).filter((a) => !a.expired);
          const wanted = cfg.artifact_name.toLowerCase();
          const matchedArtifact =
            artifacts.find((a) => a.name.toLowerCase() === wanted) ??
            artifacts.find((a) => a.name.toLowerCase().includes(wanted)) ??
            artifacts.find((a) => /playwright|junit|allure|report/i.test(a.name));

          if (matchedArtifact) {
            const zipRes = await fetchFn(matchedArtifact.archive_download_url, {
              headers,
              signal: AbortSignal.timeout(25_000),
            });
            if (zipRes.ok) {
              const zipBuf = Buffer.from(await zipRes.arrayBuffer());
              extractedReport = extractReportFromZip(zipBuf);
            }
          }
        }
      } catch {
        // Fallback to workflow summary below
      }
    }

    const titleBase = ghRun.name || ghRun.display_title || 'GitHub Actions';
    const title = ghRun.run_number ? `${titleBase} #${ghRun.run_number}` : titleBase;
    const startedMs = ghRun.run_started_at ? Date.parse(ghRun.run_started_at) : NaN;
    const finishedMs = ghRun.updated_at ? Date.parse(ghRun.updated_at) : NaN;
    const durationMs =
      Number.isFinite(startedMs) && Number.isFinite(finishedMs) && finishedMs >= startedMs
        ? finishedMs - startedMs
        : 0;

    const ingestRes = await ingestAutomationRun(
      db,
      storage,
      config,
      projectId,
      extractedReport
        ? {
            ciProvider: 'github',
            title,
            branch: ghRun.head_branch ?? null,
            commitSha: ghRun.head_sha ?? null,
            buildNumber: ghRun.run_number ? String(ghRun.run_number) : null,
            buildUrl: ghRun.html_url,
            startedAt: ghRun.run_started_at ?? ghRun.created_at ?? null,
            finishedAt: ghRun.updated_at ?? null,
            linkedRunId: opts.linkedRunId ?? null,
            overwriteManual: false,
            autoMarkAutomated: cfg.auto_mark_automated === 1,
            ...(extractedReport.playwrightReport
              ? { playwrightReport: extractedReport.playwrightReport }
              : {}),
            ...(extractedReport.junitXml ? { junitXml: extractedReport.junitXml } : {}),
            ...(extractedReport.allureResults
              ? { allureResults: extractedReport.allureResults }
              : {}),
          }
        : {
            ciProvider: 'github',
            title,
            branch: ghRun.head_branch ?? null,
            commitSha: ghRun.head_sha ?? null,
            buildNumber: ghRun.run_number ? String(ghRun.run_number) : null,
            buildUrl: ghRun.html_url,
            durationMs,
            startedAt: ghRun.run_started_at ?? ghRun.created_at ?? null,
            finishedAt: ghRun.updated_at ?? null,
            linkedRunId: opts.linkedRunId ?? null,
            overwriteManual: false,
            autoMarkAutomated: cfg.auto_mark_automated === 1,
            results: [
              {
                title: ghRun.display_title || title,
                status: mapGithubConclusion(ghRun.conclusion),
                durationMs,
                retryCount: 0,
              },
            ],
          },
      { tokenId: null },
    );
    importedRuns.push(ingestRes.run);
  }

  const msg = `Synced ${importedRuns.length}, skipped ${skippedCount} existing`;
  await db
    .updateTable('project_github_configs')
    .set({
      last_synced_at: new Date().toISOString(),
      last_sync_status: 'ok',
      last_sync_message: msg,
    })
    .where('project_id', '=', projectId)
    .execute();

  return {
    syncedCount: importedRuns.length,
    skippedCount,
    runs: importedRuns,
    message: msg,
  };
}
