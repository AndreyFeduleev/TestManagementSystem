import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  AutomationIngestInputSchema,
  AutomationRunStatusSchema,
  CiProviderSchema,
  CreateProjectApiTokenInputSchema,
  hasPermission,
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
): Promise<void> {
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

  app.post<{ Params: { projectId: string } }>(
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

      const input = AutomationIngestInputSchema.parse(request.body);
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
}
