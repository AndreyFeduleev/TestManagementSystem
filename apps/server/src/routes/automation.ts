import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AutomationIngestInputSchema,
  AutomationRunStatusSchema,
  CiProviderSchema,
  CreateAutomationAlertWebhookInputSchema,
  CreateProjectApiTokenInputSchema,
  GithubSyncConfigInputSchema,
  GithubSyncTriggerInputSchema,
  hasPermission,
  UpdateAutomationAlertWebhookInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import {
  createProjectApiToken,
  getAutomationAttachmentRecord,
  getAutomationRunDetail,
  ingestAutomationRun,
  listAutomationRuns,
  listProjectApiTokens,
  revokeProjectApiToken,
  verifyProjectApiToken,
} from '../services/automationService.js';
import {
  getAutomationAnalytics,
  getTestItemAutomationHistory,
} from '../services/automationAnalyticsService.js';
import {
  CiTriggerConfigInputSchema,
  CiTriggerRunInputSchema,
  deleteCiTriggerConfig,
  getCiTriggerConfig,
  saveCiTriggerConfig,
  triggerCiRun,
} from '../services/ciTriggerService.js';
import {
  createAutomationAlert,
  deleteAutomationAlert,
  dispatchAutomationAlerts,
  listAutomationAlerts,
  sendTestAutomationAlert,
  updateAutomationAlert,
} from '../services/automationAlertsService.js';
import {
  deleteGithubSyncConfig,
  getGithubSyncConfig,
  saveGithubSyncConfig,
  syncGithubActionsRuns,
} from '../services/githubSyncService.js';
import type { StorageAdapter } from '../storage/storageAdapter.js';

const SAFE_INLINE_IMAGES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function extractApiToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string') {
    const m = authHeader.match(/^Bearer\s+(.+)$/i);
    if (m?.[1]) return m[1].trim();
  }
  const customHeader = request.headers['x-testfed-token'];
  if (typeof customHeader === 'string' && customHeader.trim()) {
    return customHeader.trim();
  }
  return null;
}

export async function registerAutomationRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
  storage: StorageAdapter,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  // Support raw JUnit XML uploads via Content-Type: application/xml or text/xml
  for (const xmlType of ['application/xml', 'text/xml']) {
    if (!app.hasContentTypeParser(xmlType)) {
      app.addContentTypeParser(xmlType, { parseAs: 'string' }, (_req, body, done) => {
        done(null, body);
      });
    }
  }

  app.get('/api/v1/automation/uploader.mjs', async (_request, reply) => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(here, '../../../../scripts/testfed-playwright-upload.mjs'),
      path.resolve(here, '../../../scripts/testfed-playwright-upload.mjs'),
      path.resolve(process.cwd(), 'scripts/testfed-playwright-upload.mjs'),
    ];
    for (const candidate of candidates) {
      try {
        const content = await fs.readFile(candidate, 'utf8');
        return reply
          .header('Content-Type', 'application/javascript; charset=utf-8')
          .header('Cache-Control', 'public, max-age=300')
          .send(content);
      } catch {
        // try next candidate
      }
    }
    return reply.code(404).send({ error: 'Uploader script not found' });
  });
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/api-tokens',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const tokens = await listProjectApiTokens(dbHandle.db, projectId);
      return reply.send({ tokens });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/api-tokens',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = CreateProjectApiTokenInputSchema.parse(request.body);
      const created = await createProjectApiToken(
        dbHandle.db,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'api_token.created',
        entityType: 'project_api_token',
        entityId: created.token.id,
        metadata: {
          projectId,
          name: created.token.name,
          tokenPrefix: created.token.tokenPrefix,
        },
      });

      return reply.code(201).send(created);
    },
  );

  app.delete<{ Params: { projectId: string; tokenId: string } }>(
    '/api/v1/projects/:projectId/api-tokens/:tokenId',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId, tokenId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      await revokeProjectApiToken(dbHandle.db, projectId, tokenId);

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'api_token.revoked',
        entityType: 'project_api_token',
        entityId: tokenId,
        metadata: { projectId },
      });

      return reply.send({ ok: true });
    },
  );

  app.post<{
    Params: { projectId: string };
    Querystring: {
      ciProvider?: string;
      title?: string;
      branch?: string;
      commitSha?: string;
      buildNumber?: string;
      buildUrl?: string;
      environment?: string;
      linkedRunId?: string;
      overwriteManual?: string;
      autoMarkAutomated?: string;
    };
  }>(
    '/api/v1/projects/:projectId/automation/ingest',
    async (request, reply) => {
      const { projectId } = request.params;
      const rawToken = extractApiToken(request);
      let tokenId: string | null = null;

      if (rawToken !== null) {
        const tokenRow = await verifyProjectApiToken(dbHandle.db, projectId, rawToken);
        if (!tokenRow) {
          return reply.code(401).send({ error: 'Invalid or expired project API token' });
        }
        tokenId = tokenRow.id;
      } else {
        if (!request.currentUser) {
          return reply.code(401).send({ error: 'Authentication required' });
        }
        if (!hasPermission(request.currentUser.role, 'runs.write')) {
          return reply.code(403).send({ error: 'Forbidden' });
        }
        await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      }

      const rawBody = request.body as unknown;
      const q = request.query ?? {};
      const queryMeta = {
        ciProvider: q.ciProvider || 'generic',
        ...(q.title ? { title: q.title } : {}),
        ...(q.branch ? { branch: q.branch } : {}),
        ...(q.commitSha ? { commitSha: q.commitSha } : {}),
        ...(q.buildNumber ? { buildNumber: q.buildNumber } : {}),
        ...(q.buildUrl ? { buildUrl: q.buildUrl } : {}),
        ...(q.environment ? { environment: q.environment } : {}),
        ...(q.linkedRunId ? { linkedRunId: q.linkedRunId } : {}),
        overwriteManual: q.overwriteManual === '1' || q.overwriteManual === 'true',
        autoMarkAutomated: q.autoMarkAutomated === '1' || q.autoMarkAutomated === 'true',
      };

      let normalizedPayload: unknown = rawBody;
      if (typeof rawBody === 'string') {
        normalizedPayload = { ...queryMeta, junitXml: rawBody };
      } else if (Array.isArray(rawBody)) {
        normalizedPayload = { ...queryMeta, allureResults: rawBody };
      } else if (rawBody && typeof rawBody === 'object') {
        const obj = rawBody as Record<string, unknown>;
        const isRawPlaywright =
          Array.isArray(obj.suites) &&
          !('playwrightReport' in obj) &&
          !('results' in obj);
        const isSingleAllure =
          typeof obj.name === 'string' &&
          typeof obj.status === 'string' &&
          !('playwrightReport' in obj) &&
          !('junitXml' in obj) &&
          !('allureResults' in obj) &&
          !('results' in obj);
        if (isRawPlaywright) {
          normalizedPayload = { ...queryMeta, playwrightReport: obj };
        } else if (isSingleAllure) {
          normalizedPayload = { ...queryMeta, allureResults: [obj] };
        }
      }

      const input = AutomationIngestInputSchema.parse(normalizedPayload);
      const result = await ingestAutomationRun(
        dbHandle.db,
        storage,
        config,
        projectId,
        input,
        { tokenId },
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'automation.ingested',
        entityType: 'automation_run',
        entityId: result.run.id,
        metadata: {
          projectId,
          ciProvider: result.run.ciProvider,
          status: result.run.status,
          totalCount: result.run.totalCount,
          matchedCount: result.run.matchedCount,
          tokenId,
          ...(result.linkedRunSync
            ? {
                linkedRunId: result.linkedRunSync.linkedRunId,
                linkedRunUpdatedCount: result.linkedRunSync.updatedCount,
                linkedRunSkippedManualCount: result.linkedRunSync.skippedManualCount,
              }
            : {}),
        },
      });

      try {
        await dispatchAutomationAlerts(dbHandle.db, config, projectId, result.run);
      } catch (err) {
        request.log.warn({ err, projectId }, 'Failed to dispatch automation alerts');
      }

      return reply.code(201).send(result);
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: {
      branch?: string;
      status?: string;
      ciProvider?: string;
      limit?: string;
      offset?: string;
    };
  }>(
    '/api/v1/projects/:projectId/automation/runs',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);

      const status = request.query.status
        ? AutomationRunStatusSchema.parse(request.query.status)
        : undefined;
      const ciProvider = request.query.ciProvider
        ? CiProviderSchema.parse(request.query.ciProvider)
        : undefined;
      const limit = request.query.limit ? Number(request.query.limit) : undefined;
      const offset = request.query.offset ? Number(request.query.offset) : undefined;

      const data = await listAutomationRuns(dbHandle.db, projectId, {
        branch: request.query.branch?.trim() || undefined,
        status,
        ciProvider,
        limit: Number.isFinite(limit) ? limit : undefined,
        offset: Number.isFinite(offset) ? offset : undefined,
      });

      return reply.send(data);
    },
  );

  app.get<{ Params: { automationRunId: string } }>(
    '/api/v1/automation/runs/:automationRunId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { automationRunId } = request.params;
      const detail = await getAutomationRunDetail(dbHandle.db, automationRunId);
      await assertProjectAccess(dbHandle.db, request.currentUser, detail.projectId);
      return reply.send({ run: detail.run });
    },
  );

  app.get<{ Params: { attachmentId: string } }>(
    '/api/v1/automation/attachments/:attachmentId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { attachmentId } = request.params;
      const att = await getAutomationAttachmentRecord(dbHandle.db, attachmentId);
      await assertProjectAccess(dbHandle.db, request.currentUser, att.project_id);

      const buffer = await storage.get(att.storage_key);
      if (!buffer) {
        return reply.code(404).send({ error: 'Attachment file not found' });
      }

      const disposition = SAFE_INLINE_IMAGES.has(att.mime_type) ? 'inline' : 'attachment';
      const safeName = att.file_name.replace(/"/g, '_');

      return reply
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Type', att.mime_type)
        .header('Content-Disposition', `${disposition}; filename="${safeName}"`)
        .send(buffer);
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: { branch?: string; limit?: string };
  }>(
    '/api/v1/projects/:projectId/automation/analytics',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const limit = request.query.limit ? Number(request.query.limit) : undefined;
      const analytics = await getAutomationAnalytics(dbHandle.db, projectId, {
        branch: request.query.branch?.trim() || undefined,
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      return reply.send(analytics);
    },
  );

  app.get<{ Params: { itemId: string }; Querystring: { limit?: string } }>(
    '/api/v1/items/:itemId/automation-history',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const { itemId } = request.params;
      const item = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'project_id'])
        .where('id', '=', itemId)
        .executeTakeFirst();
      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, item.project_id);
      const limit = request.query.limit ? Number(request.query.limit) : undefined;
      const history = await getTestItemAutomationHistory(
        dbHandle.db,
        itemId,
        Number.isFinite(limit) ? limit : undefined,
      );
      return reply.send({ history });
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/alerts',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const alerts = await listAutomationAlerts(dbHandle.db, projectId);
      return reply.send({ alerts });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/alerts',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = CreateAutomationAlertWebhookInputSchema.parse(request.body);
      const alert = await createAutomationAlert(
        dbHandle.db,
        config,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'automation_alert.created',
        entityType: 'automation_alert_webhook',
        entityId: alert.id,
        metadata: { projectId, channel: alert.channel, name: alert.name },
      });
      return reply.code(201).send({ alert });
    },
  );

  app.patch<{ Params: { projectId: string; alertId: string } }>(
    '/api/v1/projects/:projectId/automation/alerts/:alertId',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId, alertId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = UpdateAutomationAlertWebhookInputSchema.parse(request.body);
      const alert = await updateAutomationAlert(dbHandle.db, config, projectId, alertId, input);
      return reply.send({ alert });
    },
  );

  app.delete<{ Params: { projectId: string; alertId: string } }>(
    '/api/v1/projects/:projectId/automation/alerts/:alertId',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId, alertId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      await deleteAutomationAlert(dbHandle.db, projectId, alertId);
      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { projectId: string; alertId: string } }>(
    '/api/v1/projects/:projectId/automation/alerts/:alertId/test',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId, alertId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const res = await sendTestAutomationAlert(dbHandle.db, config, projectId, alertId);
      return reply.send(res);
    },
  );

  // GitHub Actions Pull Sync
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/github',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const githubConfig = await getGithubSyncConfig(dbHandle.db, projectId);
      return reply.send({ config: githubConfig });
    },
  );

  app.put<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/github',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = GithubSyncConfigInputSchema.parse(request.body);
      const saved = await saveGithubSyncConfig(
        dbHandle.db,
        config,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'github_sync.configured',
        entityType: 'project_github_config',
        entityId: projectId,
        metadata: { repoFullName: saved.repoFullName, hasToken: saved.hasToken },
      });
      return reply.send({ config: saved });
    },
  );

  app.delete<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/github',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      await deleteGithubSyncConfig(dbHandle.db, projectId);
      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/github/sync',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = GithubSyncTriggerInputSchema.parse(request.body ?? {});
      const res = await syncGithubActionsRuns(dbHandle.db, storage, config, projectId, {
        limit: input.limit,
        linkedRunId: input.linkedRunId ?? null,
        fetchFn,
      });
      return reply.send(res);
    },
  );

  // CI Trigger (GitLab CI & GitHub Actions)
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/ci-trigger',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const ciConfig = await getCiTriggerConfig(dbHandle.db, projectId);
      return reply.send({ config: ciConfig });
    },
  );

  app.put<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/ci-trigger',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = CiTriggerConfigInputSchema.parse(request.body);
      const saved = await saveCiTriggerConfig(
        dbHandle.db,
        config,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'ci_trigger.configured',
        entityType: 'project_ci_trigger_config',
        entityId: projectId,
        metadata: { provider: saved.provider, repository: saved.repository, hasToken: saved.hasToken },
      });
      return reply.send({ config: saved });
    },
  );

  app.delete<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/ci-trigger',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      await deleteCiTriggerConfig(dbHandle.db, projectId);
      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/automation/ci-trigger/run',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = CiTriggerRunInputSchema.parse(request.body);
      const result = await triggerCiRun(dbHandle.db, config, projectId, input, fetchFn);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'ci_trigger.run',
        entityType: 'project_ci_trigger_config',
        entityId: projectId,
        metadata: {
          provider: result.provider,
          environment: result.environment,
          ref: result.ref,
          externalRunId: result.externalRunId,
        },
      });
      return reply.send(result);
    },
  );
}
