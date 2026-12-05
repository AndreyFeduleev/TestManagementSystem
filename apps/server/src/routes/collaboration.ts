import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CreateRunReportShareInputSchema,
  CreateTestItemCommentInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requireAuth, requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import {
  createRunReportShare,
  createTestItemComment,
  deleteTestItemComment,
  globalSearch,
  listRunReportShares,
  listTestItemComments,
  resolveActiveReportShare,
  revokeRunReportShare,
} from '../services/collaborationService.js';
import { generateRunHtmlReport } from '../services/runReportService.js';

export async function registerCollaborationRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  app.get<{ Querystring: { q?: string; limit?: string } }>(
    '/api/v1/search',
    { preHandler: requireAuth },
    async (request, reply) => {
      const q = request.query.q ?? '';
      const rawLimit = Number(request.query.limit ?? 8);
      const limit = Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 8;
      const results = await globalSearch(dbHandle.db, request.currentUser!, q, limit);
      return reply.send(results);
    },
  );

  app.get<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/comments',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const item = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'project_id'])
        .where('id', '=', request.params.itemId)
        .executeTakeFirst();
      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, item.project_id);
      const comments = await listTestItemComments(dbHandle.db, item.id);
      return reply.send({ comments });
    },
  );

  app.post<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/comments',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const item = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'project_id'])
        .where('id', '=', request.params.itemId)
        .executeTakeFirst();
      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, item.project_id);
      const input = CreateTestItemCommentInputSchema.parse(request.body);
      const comment = await createTestItemComment(
        dbHandle.db,
        item.id,
        request.currentUser!,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'item_comment.created',
        entityType: 'test_item',
        entityId: item.id,
        metadata: { commentId: comment.id, projectId: item.project_id },
      });
      return reply.code(201).send({ comment });
    },
  );

  app.delete<{ Params: { commentId: string } }>(
    '/api/v1/comments/:commentId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const meta = await deleteTestItemComment(
        dbHandle.db,
        request.params.commentId,
        request.currentUser!,
      );
      await assertProjectAccess(dbHandle.db, request.currentUser, meta.projectId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'item_comment.deleted',
        entityType: 'test_item',
        entityId: meta.testItemId,
        metadata: { commentId: request.params.commentId, projectId: meta.projectId },
      });
      return reply.send({ ok: true });
    },
  );

  app.get<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/shares',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const run = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'project_id'])
        .where('id', '=', request.params.runId)
        .executeTakeFirst();
      if (!run) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, run.project_id);
      const shares = await listRunReportShares(dbHandle.db, run.id);
      return reply.send({ shares });
    },
  );

  app.post<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/shares',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const run = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'project_id'])
        .where('id', '=', request.params.runId)
        .executeTakeFirst();
      if (!run) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, run.project_id);
      const input = CreateRunReportShareInputSchema.parse(request.body ?? {});
      const share = await createRunReportShare(
        dbHandle.db,
        run.id,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run_report_share.created',
        entityType: 'test_run',
        entityId: run.id,
        metadata: { shareId: share.id, label: share.label, expiresAt: share.expiresAt },
      });
      return reply.code(201).send({ share });
    },
  );

  app.delete<{ Params: { runId: string; shareId: string } }>(
    '/api/v1/runs/:runId/shares/:shareId',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const run = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'project_id'])
        .where('id', '=', request.params.runId)
        .executeTakeFirst();
      if (!run) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, run.project_id);
      await revokeRunReportShare(dbHandle.db, run.id, request.params.shareId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run_report_share.revoked',
        entityType: 'test_run',
        entityId: run.id,
        metadata: { shareId: request.params.shareId },
      });
      return reply.send({ ok: true });
    },
  );

  // Public read-only report link (intentionally unauthenticated)
  app.get<{ Params: { token: string } }>('/r/:token', async (request, reply) => {
    const share = await resolveActiveReportShare(dbHandle.db, request.params.token);
    if (!share) {
      return reply
        .code(404)
        .header('Content-Type', 'text/html; charset=utf-8')
        .header('X-Robots-Tag', 'noindex, nofollow')
        .send(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Report unavailable</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#e2e8f0}main{text-align:center;padding:24px}</style></head><body><main><h1>Report link not found or expired</h1><p>Ask the QA team for a new share link.</p></main></body></html>',
        );
    }

    const nonce = crypto.randomBytes(16).toString('base64');
    const { html } = await generateRunHtmlReport(dbHandle.db, share.run_id, {
      scriptNonce: nonce,
    });
    return reply
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('X-Robots-Tag', 'noindex, nofollow')
      .header(
        'Content-Security-Policy',
        `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'`,
      )
      .send(html);
  });
}
