import crypto from 'node:crypto';
import path from 'node:path';
import type { Kysely } from 'kysely';
import type {
  AutomationAttachmentInput,
  AutomationAttachmentRecord,
  AutomationIngestInput,
  AutomationIngestResponse,
  AutomationResultRecord,
  AutomationResultStatus,
  AutomationRunDetail,
  AutomationRunStatus,
  AutomationRunSummary,
  CiProvider,
  CreateProjectApiTokenInput,
  LinkedRunSyncSummary,
  NormalizedAutomationResultInput,
  ProjectApiTokenSummary,
  RunItemStatus,
} from '@testfed/shared';
import { hashSessionToken } from '../auth/password.js';
import type { AppConfig } from '../config.js';
import type {
  AutomationAttachmentsTable,
  AutomationResultsTable,
  AutomationRunsTable,
  Database,
  ProjectApiTokensTable,
} from '../db/types.js';
import type { StorageAdapter } from '../storage/storageAdapter.js';
import { parseAllureResults, parseJunitXmlReport } from './automationParsers.js';
import { ServiceHttpError } from './repositoryService.js';

const ALLOWED_AUTOMATION_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
]);

const TOTAL_INGEST_ATTACHMENTS_MAX_BYTES = 20 * 1024 * 1024;

// eslint-disable-next-line no-control-regex
const ANSI_ESCAPE_RE = /\x1B\[[0-9;]*[a-zA-Z]/g;

export function stripAnsi(text: string | null | undefined): string | null {
  if (!text) return null;
  const cleaned = text.replace(ANSI_ESCAPE_RE, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

function sanitizeFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  const base = path.basename(raw).replace(/[\x00-\x1f\x7f"\\]/g, '_').trim();
  return base || 'attachment';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function extractTestItemCode(
  projectKey: string,
  title: string,
  fullTitle?: string | null,
  tags?: readonly string[],
  explicitCode?: string | null,
): string | null {
  if (explicitCode && explicitCode.trim()) {
    return explicitCode.trim().toUpperCase();
  }

  const candidates: string[] = [];
  if (tags && tags.length > 0) {
    candidates.push(...tags);
  }
  candidates.push(title);
  if (fullTitle) {
    candidates.push(fullTitle);
  }

  const keyPrefix = escapeRegExp(projectKey.toUpperCase());
  const projectSpecificPatterns = [
    new RegExp(`\\[(${keyPrefix}-\\d+)\\]`, 'i'),
    new RegExp(`(?:^|\\s)@(${keyPrefix}-\\d+)(?:\\b|$)`, 'i'),
    new RegExp(`\\b(${keyPrefix}-\\d+)\\b`, 'i'),
  ];

  for (const text of candidates) {
    for (const re of projectSpecificPatterns) {
      const m = text.match(re);
      if (m?.[1]) return m[1].toUpperCase();
    }
  }

  const genericPatterns = [
    /\[([A-Z][A-Z0-9_-]*-\d+)\]/i,
    /(?:^|\s)@([A-Z][A-Z0-9_-]*-\d+)(?:\b|$)/i,
  ];

  for (const text of candidates) {
    for (const re of genericPatterns) {
      const m = text.match(re);
      if (m?.[1]) return m[1].toUpperCase();
    }
  }

  return null;
}

export function generateProjectApiToken(): {
  plainTextToken: string;
  tokenPrefix: string;
  tokenHash: string;
} {
  const plainTextToken = `tf_${crypto.randomBytes(24).toString('base64url')}`;
  return {
    plainTextToken,
    tokenPrefix: plainTextToken.slice(0, 12),
    tokenHash: hashSessionToken(plainTextToken),
  };
}

export async function verifyProjectApiToken(
  db: Kysely<Database>,
  projectId: string,
  rawToken: string,
): Promise<ProjectApiTokensTable | null> {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;

  const tokenHash = hashSessionToken(trimmed);
  const row = await db
    .selectFrom('project_api_tokens')
    .selectAll()
    .where('token_hash', '=', tokenHash)
    .where('project_id', '=', projectId)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();

  if (!row) return null;

  const nowIso = new Date().toISOString();
  if (row.expires_at && row.expires_at <= nowIso) {
    return null;
  }

  await db
    .updateTable('project_api_tokens')
    .set({ last_used_at: nowIso })
    .where('id', '=', row.id)
    .execute();

  return row;
}

function serializeToken(row: ProjectApiTokensTable): ProjectApiTokenSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    createdBy: row.created_by,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  };
}

function serializeAutomationRun(row: AutomationRunsTable): AutomationRunSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    linkedRunId: row.linked_run_id,
    ciProvider: row.ci_provider,
    title: row.title,
    branch: row.branch,
    commitSha: row.commit_sha,
    buildNumber: row.build_number,
    buildUrl: row.build_url,
    environment: row.environment,
    status: row.status,
    totalCount: row.total_count,
    passedCount: row.passed_count,
    failedCount: row.failed_count,
    flakyCount: row.flaky_count,
    skippedCount: row.skipped_count,
    matchedCount: row.matched_count,
    durationMs: row.duration_ms,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  };
}

function serializeAttachment(row: AutomationAttachmentsTable): AutomationAttachmentRecord {
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdAt: row.created_at,
  };
}

function serializeResult(
  row: AutomationResultsTable,
  attachments: AutomationAttachmentRecord[],
): AutomationResultRecord {
  return {
    id: row.id,
    automationRunId: row.automation_run_id,
    testItemId: row.test_item_id,
    matchedCode: row.matched_code,
    title: row.title,
    fullTitle: row.full_title,
    filePath: row.file_path,
    projectName: row.project_name,
    status: row.status,
    durationMs: row.duration_ms,
    retryCount: row.retry_count,
    errorMessage: row.error_message,
    stackTrace: row.stack_trace,
    attachments,
    createdAt: row.created_at,
  };
}

export async function listProjectApiTokens(
  db: Kysely<Database>,
  projectId: string,
): Promise<ProjectApiTokenSummary[]> {
  const rows = await db
    .selectFrom('project_api_tokens')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('created_at', 'desc')
    .execute();
  return rows.map(serializeToken);
}

export async function createProjectApiToken(
  db: Kysely<Database>,
  projectId: string,
  userId: string | null,
  input: CreateProjectApiTokenInput,
): Promise<{ token: ProjectApiTokenSummary; plainTextToken: string }> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const { plainTextToken, tokenPrefix, tokenHash } = generateProjectApiToken();
  const id = crypto.randomUUID();
  const now = new Date();
  const expiresAt = input.expiresInDays
    ? new Date(now.getTime() + input.expiresInDays * 86_400_000).toISOString()
    : null;

  const row: ProjectApiTokensTable = {
    id,
    project_id: projectId,
    name: input.name,
    token_prefix: tokenPrefix,
    token_hash: tokenHash,
    created_by: userId,
    last_used_at: null,
    expires_at: expiresAt,
    revoked_at: null,
    created_at: now.toISOString(),
  };

  await db.insertInto('project_api_tokens').values(row).execute();
  return { token: serializeToken(row), plainTextToken };
}

export async function revokeProjectApiToken(
  db: Kysely<Database>,
  projectId: string,
  tokenId: string,
): Promise<void> {
  const existing = await db
    .selectFrom('project_api_tokens')
    .select(['id', 'revoked_at'])
    .where('id', '=', tokenId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();

  if (!existing) {
    throw new ServiceHttpError(404, 'API token not found');
  }

  if (!existing.revoked_at) {
    await db
      .updateTable('project_api_tokens')
      .set({ revoked_at: new Date().toISOString() })
      .where('id', '=', tokenId)
      .execute();
  }
}

interface PlaywrightJsonError {
  message?: unknown;
  stack?: unknown;
}

interface PlaywrightJsonAttachment {
  name?: unknown;
  contentType?: unknown;
  body?: unknown;
}

interface PlaywrightJsonResult {
  status?: unknown;
  duration?: unknown;
  error?: PlaywrightJsonError;
  errors?: PlaywrightJsonError[];
  attachments?: PlaywrightJsonAttachment[];
}

interface PlaywrightJsonTest {
  projectName?: unknown;
  status?: unknown;
  tags?: unknown[];
  annotations?: Array<{ type?: unknown; description?: unknown }>;
  results?: PlaywrightJsonResult[];
}

interface PlaywrightJsonSpec {
  title?: unknown;
  file?: unknown;
  tags?: unknown[];
  tests?: PlaywrightJsonTest[];
}

interface PlaywrightJsonSuite {
  title?: unknown;
  file?: unknown;
  specs?: PlaywrightJsonSpec[];
  suites?: PlaywrightJsonSuite[];
}

function mapPlaywrightStatus(
  testStatus: unknown,
  lastAttemptStatus: unknown,
): AutomationResultStatus {
  if (testStatus === 'flaky') return 'flaky';
  if (testStatus === 'skipped') return 'skipped';
  if (testStatus === 'expected') return 'passed';
  if (lastAttemptStatus === 'timedOut') return 'timed_out';
  if (lastAttemptStatus === 'interrupted') return 'interrupted';
  return 'failed';
}

function collectStringArray(items: unknown[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  return items.filter((t): t is string => typeof t === 'string' && t.trim().length > 0);
}

export function parsePlaywrightJsonReport(report: Record<string, unknown>): {
  results: NormalizedAutomationResultInput[];
  startedAt: string | null;
  durationMs: number | null;
} {
  const results: NormalizedAutomationResultInput[] = [];

  const walkSuite = (
    suite: PlaywrightJsonSuite,
    titleChain: string[],
    inheritedFile: string | null,
  ) => {
    const suiteTitle = typeof suite.title === 'string' ? suite.title.trim() : '';
    const nextChain = suiteTitle ? [...titleChain, suiteTitle] : titleChain;
    const suiteFile =
      typeof suite.file === 'string' && suite.file.trim() ? suite.file.trim() : inheritedFile;

    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        const specTitle =
          typeof spec.title === 'string' && spec.title.trim()
            ? spec.title.trim()
            : 'Unnamed test';
        const specFile =
          typeof spec.file === 'string' && spec.file.trim() ? spec.file.trim() : suiteFile;
        const specTags = collectStringArray(spec.tags);
        const fullTitle = [...nextChain, specTitle].join(' › ');
        const tests = Array.isArray(spec.tests) ? spec.tests : [];

        for (const t of tests) {
          const attempts = Array.isArray(t.results) ? t.results : [];
          const lastAttempt = attempts.length > 0 ? attempts[attempts.length - 1] : undefined;
          const status = mapPlaywrightStatus(t.status, lastAttempt?.status);

          const durationMs = attempts.reduce((acc, a) => {
            const d = typeof a.duration === 'number' && Number.isFinite(a.duration) ? a.duration : 0;
            return acc + Math.max(0, Math.round(d));
          }, 0);

          const annotationTags: string[] = [];
          if (Array.isArray(t.annotations)) {
            for (const ann of t.annotations) {
              if (typeof ann?.type === 'string' && ann.type.trim()) {
                annotationTags.push(ann.type.trim());
              }
              if (typeof ann?.description === 'string' && ann.description.trim()) {
                annotationTags.push(ann.description.trim());
              }
            }
          }

          const tags = [...specTags, ...collectStringArray(t.tags), ...annotationTags];
          const primaryError =
            lastAttempt?.error ??
            (Array.isArray(lastAttempt?.errors) ? lastAttempt.errors[0] : undefined);

          const errorMessage = stripAnsi(
            typeof primaryError?.message === 'string' ? primaryError.message : null,
          );
          const stackTrace = stripAnsi(
            typeof primaryError?.stack === 'string' ? primaryError.stack : null,
          );

          const attachments: AutomationAttachmentInput[] = [];
          if (Array.isArray(lastAttempt?.attachments)) {
            for (const att of lastAttempt.attachments) {
              if (attachments.length >= 5) break;
              const mime =
                typeof att?.contentType === 'string' ? att.contentType.toLowerCase().trim() : '';
              const body = typeof att?.body === 'string' ? att.body.trim() : '';
              if (!body || !ALLOWED_AUTOMATION_MIMES.has(mime)) continue;
              const rawName =
                typeof att?.name === 'string' && att.name.trim() ? att.name.trim() : 'attachment';
              attachments.push({
                fileName: rawName.slice(0, 200),
                mimeType: mime,
                dataBase64: body,
              });
            }
          }

          results.push({
            title: specTitle.slice(0, 500),
            fullTitle: fullTitle.slice(0, 1000),
            filePath: specFile ? specFile.slice(0, 500) : null,
            projectName:
              typeof t.projectName === 'string' && t.projectName.trim()
                ? t.projectName.trim().slice(0, 120)
                : null,
            status,
            durationMs,
            retryCount: Math.max(0, attempts.length - 1),
            tags: tags.length > 0 ? tags.slice(0, 30) : undefined,
            errorMessage: errorMessage ? errorMessage.slice(0, 10_000) : null,
            stackTrace: stackTrace ? stackTrace.slice(0, 50_000) : null,
            attachments: attachments.length > 0 ? attachments : undefined,
          });
        }
      }
    }

    if (Array.isArray(suite.suites)) {
      for (const child of suite.suites) {
        walkSuite(child, nextChain, suiteFile);
      }
    }
  };

  const rootSuites = Array.isArray(report.suites)
    ? (report.suites as PlaywrightJsonSuite[])
    : [];
  for (const s of rootSuites) {
    walkSuite(s, [], null);
  }

  const stats =
    report.stats && typeof report.stats === 'object'
      ? (report.stats as Record<string, unknown>)
      : null;
  const startedAt =
    typeof stats?.startTime === 'string' && stats.startTime.trim() ? stats.startTime.trim() : null;
  const durationMs =
    typeof stats?.duration === 'number' && Number.isFinite(stats.duration)
      ? Math.max(0, Math.round(stats.duration))
      : null;

  return { results, startedAt, durationMs };
}

function decodeAutomationAttachment(
  att: AutomationAttachmentInput,
  maxBytesPerFile: number,
): { fileName: string; mimeType: string; buffer: Buffer; ext: string } {
  const mimeType = att.mimeType.toLowerCase().trim();
  if (!ALLOWED_AUTOMATION_MIMES.has(mimeType)) {
    throw new ServiceHttpError(400, `Unsupported attachment MIME type: ${mimeType}`);
  }
  const base64Clean = att.dataBase64.includes(',')
    ? att.dataBase64.split(',')[1]!
    : att.dataBase64;
  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length === 0) {
    throw new ServiceHttpError(400, 'Attachment file is empty');
  }
  if (buffer.length > maxBytesPerFile) {
    throw new ServiceHttpError(413, 'Attachment exceeds maximum allowed size');
  }
  const fileName = sanitizeFileName(att.fileName);
  const rawExt = path.extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const ext = rawExt.length <= 10 ? rawExt : '';
  return { fileName, mimeType, buffer, ext };
}

function mapAutomationResultToRunStatus(status: AutomationResultStatus): RunItemStatus {
  if (status === 'failed' || status === 'timed_out' || status === 'interrupted') {
    return 'failed';
  }
  if (status === 'passed' || status === 'flaky') {
    return 'passed';
  }
  return 'skipped';
}

function runStatusSeverityRank(status: RunItemStatus): number {
  if (status === 'failed') return 3;
  if (status === 'passed') return 2;
  return 1;
}

export async function ingestAutomationRun(
  db: Kysely<Database>,
  storage: StorageAdapter,
  config: AppConfig,
  projectId: string,
  input: AutomationIngestInput,
  authContext: { tokenId: string | null },
): Promise<AutomationIngestResponse> {
  const project = await db
    .selectFrom('projects')
    .select(['id', 'key'])
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  let linkedRunRow: { id: string; status: 'open' | 'closed' } | undefined;
  if (input.linkedRunId) {
    linkedRunRow = await db
      .selectFrom('test_runs')
      .select(['id', 'status'])
      .where('id', '=', input.linkedRunId)
      .where('project_id', '=', projectId)
      .executeTakeFirst();
    if (!linkedRunRow) {
      throw new ServiceHttpError(400, 'Linked test run not found in project');
    }
  }

  let parsedDurationMs: number | null = null;
  let parsedStartedAt: string | null = null;
  const normalizedResults: NormalizedAutomationResultInput[] = [];

  if (input.playwrightReport) {
    const parsed = parsePlaywrightJsonReport(input.playwrightReport);
    normalizedResults.push(...parsed.results);
    parsedDurationMs = parsed.durationMs;
    parsedStartedAt = parsed.startedAt;
  }
  if (input.junitXml) {
    const parsed = parseJunitXmlReport(input.junitXml);
    normalizedResults.push(...parsed.results);
    if (parsedDurationMs === null && parsed.durationMs !== null) {
      parsedDurationMs = parsed.durationMs;
    }
  }
  if (input.allureResults && input.allureResults.length > 0) {
    const parsed = parseAllureResults(input.allureResults);
    normalizedResults.push(...parsed.results);
    if (parsedDurationMs === null && parsed.durationMs !== null) {
      parsedDurationMs = parsed.durationMs;
    }
  }
  if (input.results && input.results.length > 0) {
    normalizedResults.push(...input.results);
  }

  if (normalizedResults.length === 0) {
    throw new ServiceHttpError(400, 'No test results found in payload');
  }

  const projectItems = await db
    .selectFrom('test_items')
    .select(['id', 'code', 'automation_status'])
    .where('project_id', '=', projectId)
    .where('deleted_at', 'is', null)
    .execute();

  const itemByCode = new Map<string, { id: string; code: string; automationStatus: string }>();
  for (const it of projectItems) {
    itemByCode.set(it.code.toUpperCase(), {
      id: it.id,
      code: it.code,
      automationStatus: it.automation_status,
    });
  }

  const maxBytesPerFile = config.ATTACHMENT_MAX_MB * 1024 * 1024;
  let totalAttachmentBytes = 0;

  const nowIso = new Date().toISOString();
  const runId = crypto.randomUUID();
  let passedCount = 0;
  let failedCount = 0;
  let flakyCount = 0;
  let skippedCount = 0;
  let matchedCount = 0;
  let summedDurationMs = 0;

  const matchedCodesSet = new Set<string>();
  const itemIdsToMarkAutomated = new Set<string>();

  const resultRows: AutomationResultsTable[] = [];
  const attachmentRows: Array<{ row: AutomationAttachmentsTable; buffer: Buffer }> = [];
  const bestResultByTestItemId = new Map<
    string,
    { runStatus: RunItemStatus; row: AutomationResultsTable }
  >();

  for (const r of normalizedResults) {
    const extractedCode = extractTestItemCode(
      project.key,
      r.title,
      r.fullTitle,
      r.tags,
      r.matchedCode,
    );
    const matchedItem = extractedCode ? itemByCode.get(extractedCode.toUpperCase()) : undefined;

    if (matchedItem) {
      matchedCount += 1;
      matchedCodesSet.add(matchedItem.code);
      if (input.autoMarkAutomated && matchedItem.automationStatus !== 'automated') {
        itemIdsToMarkAutomated.add(matchedItem.id);
      }
    }

    if (r.status === 'passed') passedCount += 1;
    else if (r.status === 'flaky') flakyCount += 1;
    else if (r.status === 'skipped') skippedCount += 1;
    else failedCount += 1;

    summedDurationMs += r.durationMs ?? 0;

    const resultId = crypto.randomUUID();
    const resultRow: AutomationResultsTable = {
      id: resultId,
      automation_run_id: runId,
      test_item_id: matchedItem ? matchedItem.id : null,
      matched_code: matchedItem ? matchedItem.code : extractedCode,
      title: r.title,
      full_title: r.fullTitle ?? null,
      file_path: r.filePath ?? null,
      project_name: r.projectName ?? null,
      status: r.status,
      duration_ms: r.durationMs ?? 0,
      retry_count: r.retryCount ?? 0,
      error_message: stripAnsi(r.errorMessage),
      stack_trace: stripAnsi(r.stackTrace),
      created_at: nowIso,
    };
    resultRows.push(resultRow);

    if (matchedItem) {
      const mappedRunStatus = mapAutomationResultToRunStatus(r.status);
      const existingBest = bestResultByTestItemId.get(matchedItem.id);
      if (
        !existingBest ||
        runStatusSeverityRank(mappedRunStatus) > runStatusSeverityRank(existingBest.runStatus)
      ) {
        bestResultByTestItemId.set(matchedItem.id, {
          runStatus: mappedRunStatus,
          row: resultRow,
        });
      }
    }

    if (r.attachments && r.attachments.length > 0) {
      for (const att of r.attachments) {
        const decoded = decodeAutomationAttachment(att, maxBytesPerFile);
        totalAttachmentBytes += decoded.buffer.length;
        if (totalAttachmentBytes > TOTAL_INGEST_ATTACHMENTS_MAX_BYTES) {
          throw new ServiceHttpError(413, 'Total attachments payload exceeds 20 MB limit');
        }
        const attId = crypto.randomUUID();
        const storageKey = `${projectId}/automation/${attId}${decoded.ext}`;
        attachmentRows.push({
          row: {
            id: attId,
            project_id: projectId,
            automation_result_id: resultId,
            file_name: decoded.fileName,
            mime_type: decoded.mimeType,
            size_bytes: decoded.buffer.length,
            storage_key: storageKey,
            created_at: nowIso,
          },
          buffer: decoded.buffer,
        });
      }
    }
  }

  for (const item of attachmentRows) {
    await storage.put(item.row.storage_key, item.buffer);
  }

  const runStatus: AutomationRunStatus = failedCount > 0 ? 'failed' : 'passed';
  const defaultTitle =
    input.title?.trim() ||
    `Playwright${input.branch ? ` (${input.branch})` : ''}${input.buildNumber ? ` #${input.buildNumber}` : ''}`;

  const runRow: AutomationRunsTable = {
    id: runId,
    project_id: projectId,
    linked_run_id: input.linkedRunId ?? null,
    token_id: authContext.tokenId,
    ci_provider: input.ciProvider,
    title: defaultTitle,
    branch: input.branch?.trim() || null,
    commit_sha: input.commitSha?.trim() || null,
    build_number: input.buildNumber?.trim() || null,
    build_url: input.buildUrl?.trim() || null,
    environment: input.environment?.trim() || null,
    status: runStatus,
    total_count: normalizedResults.length,
    passed_count: passedCount,
    failed_count: failedCount,
    flaky_count: flakyCount,
    skipped_count: skippedCount,
    matched_count: matchedCount,
    duration_ms: input.durationMs ?? parsedDurationMs ?? summedDurationMs,
    started_at: input.startedAt ?? parsedStartedAt ?? null,
    finished_at: input.finishedAt ?? nowIso,
    created_at: nowIso,
  };

  let linkedRunSync: LinkedRunSyncSummary | undefined;

  await db.transaction().execute(async (trx) => {
    await trx.insertInto('automation_runs').values(runRow).execute();

    for (const rRow of resultRows) {
      await trx.insertInto('automation_results').values(rRow).execute();
    }

    for (const att of attachmentRows) {
      await trx.insertInto('automation_attachments').values(att.row).execute();
    }

    if (itemIdsToMarkAutomated.size > 0) {
      await trx
        .updateTable('test_items')
        .set({ automation_status: 'automated', updated_at: nowIso })
        .where('id', 'in', [...itemIdsToMarkAutomated])
        .execute();
    }

    if (linkedRunRow) {
      if (linkedRunRow.status === 'closed') {
        linkedRunSync = {
          linkedRunId: linkedRunRow.id,
          updatedCount: 0,
          skippedManualCount: 0,
          skippedClosedRun: true,
        };
      } else {
        let updatedCount = 0;
        let skippedManualCount = 0;

        if (bestResultByTestItemId.size > 0) {
          const runItems = await trx
            .selectFrom('run_items')
            .select(['id', 'test_item_id', 'status', 'result_source', 'actual_result'])
            .where('run_id', '=', linkedRunRow.id)
            .execute();

          for (const ri of runItems) {
            if (!ri.test_item_id) continue;
            const match = bestResultByTestItemId.get(ri.test_item_id);
            if (!match) continue;

            const isManual = ri.status !== 'untested' && ri.result_source !== 'automation';
            if (isManual && !input.overwriteManual) {
              skippedManualCount += 1;
              continue;
            }

            const nextActualResult =
              match.runStatus === 'failed'
                ? match.row.error_message
                  ? match.row.error_message.slice(0, 2000)
                  : ri.actual_result
                : ri.result_source === 'automation' || ri.status === 'untested'
                  ? null
                  : ri.actual_result;

            await trx
              .updateTable('run_items')
              .set({
                status: match.runStatus,
                result_source: 'automation',
                automation_result_id: match.row.id,
                executed_by: null,
                executed_at: nowIso,
                actual_result: nextActualResult,
              })
              .where('id', '=', ri.id)
              .execute();

            updatedCount += 1;
          }
        }

        linkedRunSync = {
          linkedRunId: linkedRunRow.id,
          updatedCount,
          skippedManualCount,
          skippedClosedRun: false,
        };
      }
    }
  });

  return {
    run: serializeAutomationRun(runRow),
    matchedCodes: [...matchedCodesSet],
    unmatchedCount: normalizedResults.length - matchedCount,
    ...(linkedRunSync ? { linkedRunSync } : {}),
  };
}

export async function listAutomationRuns(
  db: Kysely<Database>,
  projectId: string,
  filters: {
    branch?: string;
    status?: AutomationRunStatus;
    ciProvider?: CiProvider;
    limit?: number;
    offset?: number;
  },
): Promise<{ runs: AutomationRunSummary[] }> {
  let query = db
    .selectFrom('automation_runs')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('created_at', 'desc');

  if (filters.branch) {
    query = query.where('branch', '=', filters.branch);
  }
  if (filters.status) {
    query = query.where('status', '=', filters.status);
  }
  if (filters.ciProvider) {
    query = query.where('ci_provider', '=', filters.ciProvider);
  }

  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);
  const rows = await query.limit(limit).offset(offset).execute();

  return { runs: rows.map(serializeAutomationRun) };
}

export async function getAutomationRunDetail(
  db: Kysely<Database>,
  automationRunId: string,
): Promise<{ run: AutomationRunDetail; projectId: string }> {
  const runRow = await db
    .selectFrom('automation_runs')
    .selectAll()
    .where('id', '=', automationRunId)
    .executeTakeFirst();

  if (!runRow) {
    throw new ServiceHttpError(404, 'Automation run not found');
  }

  const resultRows = await db
    .selectFrom('automation_results')
    .selectAll()
    .where('automation_run_id', '=', automationRunId)
    .orderBy('created_at', 'asc')
    .execute();

  const resultIds = resultRows.map((r) => r.id);
  const attachmentsByResult = new Map<string, AutomationAttachmentRecord[]>();

  if (resultIds.length > 0) {
    const attRows = await db
      .selectFrom('automation_attachments')
      .selectAll()
      .where('automation_result_id', 'in', resultIds)
      .orderBy('created_at', 'asc')
      .execute();

    for (const att of attRows) {
      const list = attachmentsByResult.get(att.automation_result_id) ?? [];
      list.push(serializeAttachment(att));
      attachmentsByResult.set(att.automation_result_id, list);
    }
  }

  return {
    projectId: runRow.project_id,
    run: {
      ...serializeAutomationRun(runRow),
      results: resultRows.map((r) =>
        serializeResult(r, attachmentsByResult.get(r.id) ?? []),
      ),
    },
  };
}

export async function getAutomationAttachmentRecord(
  db: Kysely<Database>,
  attachmentId: string,
): Promise<AutomationAttachmentsTable> {
  const row = await db
    .selectFrom('automation_attachments')
    .selectAll()
    .where('id', '=', attachmentId)
    .executeTakeFirst();

  if (!row) {
    throw new ServiceHttpError(404, 'Automation attachment not found');
  }
  return row;
}
