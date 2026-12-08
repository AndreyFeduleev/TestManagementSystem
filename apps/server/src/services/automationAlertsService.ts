import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import type {
  AutomationAlertChannel,
  AutomationAlertWebhookSummary,
  AutomationRunSummary,
  CreateAutomationAlertWebhookInput,
  UpdateAutomationAlertWebhookInput,
} from '@testfed/shared';
import type { serializeRun } from './runsService.js';
import type { AppConfig } from '../config.js';
import type { AutomationAlertWebhooksTable, Database } from '../db/types.js';
import { decryptSecret, encryptSecret, resolveMasterKey } from './cryptoService.js';
import { ServiceHttpError } from './repositoryService.js';
import { validateTrackerBaseUrl } from './trackerSecurity.js';

function maskWebhookTarget(channel: AutomationAlertChannel, resolvedUrl: string): string {
  if (channel === 'telegram') {
    return 'telegram:bot***';
  }
  try {
    const u = new URL(resolvedUrl);
    return `${u.protocol}//${u.host}/***`;
  } catch {
    return '***';
  }
}

function resolveAndValidateAlertTarget(
  channel: AutomationAlertChannel,
  rawTarget: string,
  allowedHostsCsv: string,
): { resolvedUrl: string; targetPreview: string } {
  const trimmed = rawTarget.trim();
  let candidate = trimmed;
  if (channel === 'telegram' && !/^https?:\/\//i.test(trimmed)) {
    candidate = `https://api.telegram.org/bot${trimmed}/sendMessage`;
  }
  const resolvedUrl = validateTrackerBaseUrl(candidate, allowedHostsCsv);
  return {
    resolvedUrl,
    targetPreview: maskWebhookTarget(channel, resolvedUrl),
  };
}

function serializeAlertWebhook(row: AutomationAlertWebhooksTable): AutomationAlertWebhookSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    channel: row.channel,
    targetPreview: row.target_preview,
    telegramChatId: row.telegram_chat_id,
    triggerOnFailure: row.trigger_on_failure === 1,
    triggerOnRunClosed: row.trigger_on_run_closed === 1,
    minPassRatePct: row.min_pass_rate_pct,
    branchFilter: row.branch_filter,
    isEnabled: row.is_enabled === 1,
    lastTriggeredAt: row.last_triggered_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listAutomationAlerts(
  db: Kysely<Database>,
  projectId: string,
): Promise<AutomationAlertWebhookSummary[]> {
  const rows = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('created_at', 'desc')
    .execute();
  return rows.map(serializeAlertWebhook);
}

export async function createAutomationAlert(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  userId: string | null,
  input: CreateAutomationAlertWebhookInput,
): Promise<AutomationAlertWebhookSummary> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const { resolvedUrl, targetPreview } = resolveAndValidateAlertTarget(
    input.channel,
    input.targetUrl,
    config.INTEGRATION_ALLOWED_HOSTS,
  );
  const key = resolveMasterKey(config);
  const encrypted = encryptSecret(resolvedUrl, key);
  const nowIso = new Date().toISOString();

  const row: AutomationAlertWebhooksTable = {
    id: crypto.randomUUID(),
    project_id: projectId,
    name: input.name,
    channel: input.channel,
    target_url_encrypted: encrypted,
    target_preview: targetPreview,
    telegram_chat_id: input.channel === 'telegram' ? (input.telegramChatId?.trim() || null) : null,
    trigger_on_failure: input.triggerOnFailure ? 1 : 0,
    trigger_on_run_closed: input.triggerOnRunClosed ? 1 : 0,
    min_pass_rate_pct: input.minPassRatePct ?? null,
    branch_filter: input.branchFilter?.trim() || null,
    is_enabled: input.isEnabled ? 1 : 0,
    last_triggered_at: null,
    last_status: null,
    last_error: null,
    created_by: userId,
    created_at: nowIso,
    updated_at: nowIso,
  };

  await db.insertInto('automation_alert_webhooks').values(row).execute();
  return serializeAlertWebhook(row);
}

export async function updateAutomationAlert(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  alertId: string,
  input: UpdateAutomationAlertWebhookInput,
): Promise<AutomationAlertWebhookSummary> {
  const existing = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('id', '=', alertId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Alert webhook not found');
  }

  const nextChannel = input.channel ?? existing.channel;
  let nextEncrypted = existing.target_url_encrypted;
  let nextPreview = existing.target_preview;

  if (input.targetUrl !== undefined) {
    const { resolvedUrl, targetPreview } = resolveAndValidateAlertTarget(
      nextChannel,
      input.targetUrl,
      config.INTEGRATION_ALLOWED_HOSTS,
    );
    nextEncrypted = encryptSecret(resolvedUrl, resolveMasterKey(config));
    nextPreview = targetPreview;
  }

  const nextChatId =
    nextChannel === 'telegram'
      ? input.telegramChatId !== undefined
        ? (input.telegramChatId?.trim() || null)
        : existing.telegram_chat_id
      : null;

  if (nextChannel === 'telegram' && !nextChatId) {
    throw new ServiceHttpError(400, 'Telegram chat ID is required');
  }

  const nowIso = new Date().toISOString();
  await db
    .updateTable('automation_alert_webhooks')
    .set({
      name: input.name ?? existing.name,
      channel: nextChannel,
      target_url_encrypted: nextEncrypted,
      target_preview: nextPreview,
      telegram_chat_id: nextChatId,
      trigger_on_failure:
        input.triggerOnFailure !== undefined
          ? input.triggerOnFailure
            ? 1
            : 0
          : existing.trigger_on_failure,
      trigger_on_run_closed:
        input.triggerOnRunClosed !== undefined
          ? input.triggerOnRunClosed
            ? 1
            : 0
          : existing.trigger_on_run_closed,
      min_pass_rate_pct:
        input.minPassRatePct !== undefined ? input.minPassRatePct : existing.min_pass_rate_pct,
      branch_filter:
        input.branchFilter !== undefined
          ? (input.branchFilter?.trim() || null)
          : existing.branch_filter,
      is_enabled:
        input.isEnabled !== undefined ? (input.isEnabled ? 1 : 0) : existing.is_enabled,
      updated_at: nowIso,
    })
    .where('id', '=', alertId)
    .execute();

  const updated = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('id', '=', alertId)
    .executeTakeFirstOrThrow();
  return serializeAlertWebhook(updated);
}

export async function deleteAutomationAlert(
  db: Kysely<Database>,
  projectId: string,
  alertId: string,
): Promise<void> {
  const existing = await db
    .selectFrom('automation_alert_webhooks')
    .select('id')
    .where('id', '=', alertId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Alert webhook not found');
  }
  await db
    .deleteFrom('automation_alert_webhooks')
    .where('id', '=', alertId)
    .execute();
}

function buildAlertPayload(
  webhook: AutomationAlertWebhooksTable,
  projectName: string,
  run: AutomationRunSummary,
  passRatePct: number,
  reason: string,
): unknown {
  const summaryText = [
    `[Testfed CI Alert] ${projectName}: ${run.title}`,
    `Status: ${run.status.toUpperCase()} (${passRatePct}% passed: ${run.passedCount}/${run.totalCount}, failed=${run.failedCount}, flaky=${run.flakyCount})`,
    run.branch ? `Branch: ${run.branch}` : null,
    `Trigger: ${reason}`,
    run.buildUrl ? `Build: ${run.buildUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  if (webhook.channel === 'slack') {
    return { text: summaryText };
  }
  if (webhook.channel === 'mattermost') {
    return { username: 'Testfed', text: summaryText };
  }
  if (webhook.channel === 'telegram') {
    return {
      chat_id: webhook.telegram_chat_id,
      text: summaryText,
      disable_web_page_preview: true,
    };
  }
  return {
    event: 'automation.alert',
    reason,
    project: { id: run.projectId, name: projectName },
    passRatePct,
    run,
  };
}

async function deliverWebhook(
  db: Kysely<Database>,
  config: AppConfig,
  webhook: AutomationAlertWebhooksTable,
  payload: unknown,
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; error?: string }> {
  const nowIso = new Date().toISOString();
  try {
    const targetUrl = decryptSecret(webhook.target_url_encrypted, resolveMasterKey(config));
    validateTrackerBaseUrl(targetUrl, config.INTEGRATION_ALLOWED_HOSTS);

    const res = await fetchFn(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const errMsg = `HTTP ${res.status}`;
      await db
        .updateTable('automation_alert_webhooks')
        .set({ last_triggered_at: nowIso, last_status: 'error', last_error: errMsg })
        .where('id', '=', webhook.id)
        .execute();
      return { ok: false, error: errMsg };
    }

    await db
      .updateTable('automation_alert_webhooks')
      .set({ last_triggered_at: nowIso, last_status: 'ok', last_error: null })
      .where('id', '=', webhook.id)
      .execute();
    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 300) : 'Delivery failed';
    await db
      .updateTable('automation_alert_webhooks')
      .set({ last_triggered_at: nowIso, last_status: 'error', last_error: errMsg })
      .where('id', '=', webhook.id)
      .execute();
    return { ok: false, error: errMsg };
  }
}

export async function dispatchAutomationAlerts(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  run: AutomationRunSummary,
): Promise<void> {
  const webhooks = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('project_id', '=', projectId)
    .where('is_enabled', '=', 1)
    .execute();

  if (webhooks.length === 0) return;

  const project = await db
    .selectFrom('projects')
    .select('name')
    .where('id', '=', projectId)
    .executeTakeFirst();
  const projectName = project?.name ?? projectId;

  const passRatePct =
    run.totalCount > 0
      ? Math.round(((run.passedCount + run.flakyCount) / run.totalCount) * 100)
      : 0;

  for (const wh of webhooks) {
    if (wh.branch_filter && wh.branch_filter !== run.branch) {
      continue;
    }
    const failedTrigger = wh.trigger_on_failure === 1 && run.status !== 'passed';
    const passRateTrigger =
      wh.min_pass_rate_pct !== null && passRatePct < wh.min_pass_rate_pct;

    if (!failedTrigger && !passRateTrigger) {
      continue;
    }

    const reason = failedTrigger
      ? `run_status=${run.status}`
      : `pass_rate=${passRatePct}% < ${wh.min_pass_rate_pct}%`;

    const payload = buildAlertPayload(wh, projectName, run, passRatePct, reason);
    await deliverWebhook(db, config, wh, payload);
  }
}

export async function dispatchRunClosedAlerts(
  db: Kysely<Database>,
  config: AppConfig,
  run: ReturnType<typeof serializeRun>,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const webhooks = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('project_id', '=', run.projectId)
    .where('is_enabled', '=', 1)
    .where('trigger_on_run_closed', '=', 1)
    .execute();

  if (webhooks.length === 0) return;

  const project = await db
    .selectFrom('projects')
    .select('name')
    .where('id', '=', run.projectId)
    .executeTakeFirst();
  const projectName = project?.name ?? run.projectId;

  const passRatePct =
    run.stats.total > 0 ? Math.round((run.stats.passed / run.stats.total) * 100) : 0;
  const baseUrl = config.APP_BASE_URL.trim().replace(/\/+$/, '');
  const runUrl = baseUrl ? `${baseUrl}/runs/${run.id}` : null;

  const summaryText = [
    `[Testfed Run Closed] ${projectName}: ${run.title}`,
    `Passed: ${run.stats.passed}/${run.stats.total} (${passRatePct}%), Failed: ${run.stats.failed}, Blocked: ${run.stats.blocked}, Skipped: ${run.stats.skipped}`,
    run.environment ? `Environment: ${run.environment}` : null,
    runUrl ? `Run URL: ${runUrl}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  for (const wh of webhooks) {
    let payload: unknown;
    if (wh.channel === 'slack') {
      payload = { text: summaryText };
    } else if (wh.channel === 'mattermost') {
      payload = { username: 'Testfed', text: summaryText };
    } else if (wh.channel === 'telegram') {
      payload = {
        chat_id: wh.telegram_chat_id,
        text: summaryText,
        disable_web_page_preview: true,
      };
    } else {
      payload = {
        event: 'run.closed',
        project: { id: run.projectId, name: projectName },
        passRatePct,
        runUrl,
        run,
      };
    }
    await deliverWebhook(db, config, wh, payload, fetchFn);
  }
}

export async function sendTestAutomationAlert(
  db: Kysely<Database>,
  config: AppConfig,
  projectId: string,
  alertId: string,
): Promise<{ ok: boolean; error?: string }> {
  const webhook = await db
    .selectFrom('automation_alert_webhooks')
    .selectAll()
    .where('id', '=', alertId)
    .where('project_id', '=', projectId)
    .executeTakeFirst();
  if (!webhook) {
    throw new ServiceHttpError(404, 'Alert webhook not found');
  }

  const project = await db
    .selectFrom('projects')
    .select('name')
    .where('id', '=', projectId)
    .executeTakeFirst();

  const syntheticRun: AutomationRunSummary = {
    id: '00000000-0000-0000-0000-000000000000',
    projectId,
    linkedRunId: null,
    ciProvider: 'generic',
    title: 'Test Alert Verification',
    branch: webhook.branch_filter ?? 'main',
    commitSha: '0000000',
    buildNumber: '0',
    buildUrl: null,
    environment: 'test',
    status: 'failed',
    totalCount: 10,
    passedCount: 8,
    failedCount: 2,
    flakyCount: 0,
    skippedCount: 0,
    matchedCount: 10,
    durationMs: 1200,
    startedAt: null,
    finishedAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };

  const payload = buildAlertPayload(
    webhook,
    project?.name ?? projectId,
    syntheticRun,
    80,
    'manual_test',
  );
  return deliverWebhook(db, config, webhook, payload);
}
