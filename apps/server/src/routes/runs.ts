import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { runApiChecksForRun } from '../services/apiRunnerService.js';
import {
  BulkAssignRunItemsInputSchema,
  CreateCrossProjectRunInputSchema,
  CreateIssueLinkInputSchema,
  CreateRunInputSchema,
  CreateTestPlanInputSchema,
  RerunFailedInputSchema,
  UpdateRunInputSchema,
  UpdateRunItemInputSchema,
  UpdateTestPlanInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import {
  assertProjectAccess,
  assertProjectPermission,
  getAccessibleProjectIds,
} from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import type { RunItemStatus } from '@testfed/shared';
import type { AppConfig } from '../config.js';
import { decryptSecret, resolveMasterKey } from '../services/cryptoService.js';
import { dispatchRunClosedAlerts } from '../services/automationAlertsService.js';
import { generateRunHtmlReport } from '../services/runReportService.js';
import { getTrackerAdapter } from '../services/trackers/registry.js';
import {
  bulkAssignRunItems,
  computeRunStats,
  createCrossProjectTestRun,
  createTestRun,
  getRunDetail,
  rerunTestRun,
  serializeRun,
  updateRunItemResult,
} from '../services/runsService.js';
import {
  compareTestRuns,
  createTestPlan,
  deleteTestPlan,
  listTestPlans,
  updateTestPlan,
} from '../services/testPlansService.js';

export async function registerRunRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
  config?: AppConfig,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  app.get<{
    Querystring: {
      projectId?: string;
      status?: string;
      q?: string;
      limit?: string;
    };
  }>(
    '/api/v1/runs',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const allowedIds = await getAccessibleProjectIds(dbHandle.db, request.currentUser);
      if (allowedIds !== null && allowedIds.length === 0) {
        return reply.send({ runs: [] });
      }

      const { projectId, status, q } = request.query;
      const limit = Math.min(Math.max(Number(request.query.limit) || 100, 1), 200);

      if (projectId && allowedIds !== null && !allowedIds.includes(projectId)) {
        return reply.code(403).send({ error: 'You do not have access to this project' });
      }

      let query = dbHandle.db
        .selectFrom('test_runs')
        .innerJoin('projects', 'projects.id', 'test_runs.project_id')
        .select([
          'test_runs.id',
          'test_runs.project_id',
          'test_runs.title',
          'test_runs.description',
          'test_runs.environment',
          'test_runs.status',
          'test_runs.plan_id',
          'test_runs.created_by',
          'test_runs.created_at',
          'test_runs.closed_at',
          'projects.key as projectKey',
          'projects.name as projectName',
        ])
        .orderBy('test_runs.created_at', 'desc')
        .limit(limit);

      if (allowedIds !== null) {
        query = query.where('test_runs.project_id', 'in', allowedIds);
      }
      if (projectId) {
        query = query.where('test_runs.project_id', '=', projectId);
      }
      if (status === 'open' || status === 'closed') {
        query = query.where('test_runs.status', '=', status);
      }
      if (q && q.trim()) {
        const pattern = `%${q.trim()}%`;
        query = query.where((eb) =>
          eb.or([
            eb('test_runs.title', 'like', pattern),
            eb('projects.key', 'like', pattern),
            eb('projects.name', 'like', pattern),
          ]),
        );
      }

      const rows = await query.execute();
      if (rows.length === 0) {
        return reply.send({ runs: [] });
      }

      const runIds = rows.map((r) => r.id);
      const itemStatuses = await dbHandle.db
        .selectFrom('run_items')
        .select(['run_id', 'status'])
        .where('run_id', 'in', runIds)
        .execute();

      const statusesByRun = new Map<string, RunItemStatus[]>();
      for (const row of itemStatuses) {
        const list = statusesByRun.get(row.run_id) ?? [];
        list.push(row.status);
        statusesByRun.set(row.run_id, list);
      }

      return reply.send({
        runs: rows.map((r) => ({
          ...serializeRun(r, computeRunStats(statusesByRun.get(r.id) ?? [])),
          projectKey: r.projectKey,
          projectName: r.projectName,
        })),
      });
    },
  );

  app.post(
    '/api/v1/runs',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const input = CreateCrossProjectRunInputSchema.parse(request.body);
      for (const pid of input.projectIds) {
        await assertProjectAccess(dbHandle.db, request.currentUser, pid);
      }
      const detail = await createCrossProjectTestRun(
        dbHandle.db,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.created',
        entityType: 'test_run',
        entityId: detail?.run.id ?? null,
        metadata: {
          projectIds: input.projectIds,
          title: input.title,
          total: detail?.run.stats.total ?? 0,
        },
      });

      return reply.code(201).send(detail);
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/runs',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const runs = await dbHandle.db
        .selectFrom('test_runs')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'desc')
        .execute();

      if (runs.length === 0) {
        return reply.send({ runs: [] });
      }

      const runIds = runs.map((r) => r.id);
      const itemStatuses = await dbHandle.db
        .selectFrom('run_items')
        .select(['run_id', 'status'])
        .where('run_id', 'in', runIds)
        .execute();

      const statusesByRun = new Map<string, RunItemStatus[]>();
      for (const row of itemStatuses) {
        const list = statusesByRun.get(row.run_id) ?? [];
        list.push(row.status);
        statusesByRun.set(row.run_id, list);
      }

      return reply.send({
        runs: runs.map((r) => serializeRun(r, computeRunStats(statusesByRun.get(r.id) ?? []))),
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/runs',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectPermission(dbHandle.db, request.currentUser, projectId, 'runs.write');
      const input = CreateRunInputSchema.parse(request.body);
      const detail = await createTestRun(
        dbHandle.db,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.created',
        entityType: 'test_run',
        entityId: detail?.run.id ?? null,
        metadata: { projectId, title: input.title, total: detail?.run.stats.total ?? 0 },
      });

      return reply.code(201).send(detail);
    },
  );

  app.get<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const detail = await getRunDetail(dbHandle.db, request.params.runId);
      if (!detail) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, detail.run.projectId);
      return reply.send(detail);
    },
  );

  app.patch<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { runId } = request.params;
      const input = UpdateRunInputSchema.parse(request.body);

      const existing = await dbHandle.db
        .selectFrom('test_runs')
        .selectAll()
        .where('id', '=', runId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectPermission(
        dbHandle.db,
        request.currentUser,
        existing.project_id,
        'runs.manage',
      );

      const updates: {
        title?: string;
        description?: string | null;
        environment?: string | null;
        plan_id?: string | null;
        status?: typeof existing.status;
        closed_at?: string | null;
      } = {};

      if (input.title !== undefined) updates.title = input.title;
      if (input.description !== undefined) updates.description = input.description;
      if (input.environment !== undefined) updates.environment = input.environment;
      if (input.planId !== undefined) {
        if (input.planId !== null) {
          const plan = await dbHandle.db
            .selectFrom('test_plans')
            .select('id')
            .where('id', '=', input.planId)
            .where('project_id', '=', existing.project_id)
            .executeTakeFirst();
          if (!plan) {
            return reply.code(404).send({ error: 'Test plan not found' });
          }
        }
        updates.plan_id = input.planId;
      }
      if (input.status !== undefined) {
        updates.status = input.status;
        updates.closed_at = input.status === 'closed' ? new Date().toISOString() : null;
      }

      if (Object.keys(updates).length > 0) {
        await dbHandle.db
          .updateTable('test_runs')
          .set(updates)
          .where('id', '=', runId)
          .execute();
      }

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.updated',
        entityType: 'test_run',
        entityId: runId,
        metadata: updates,
      });

      const detail = await getRunDetail(dbHandle.db, runId);
      if (existing.status !== 'closed' && input.status === 'closed' && config && detail) {
        await dispatchRunClosedAlerts(dbHandle.db, config, detail.run, fetchFn).catch((err) =>
          app.log.error(err, 'Run closed alert dispatch failed'),
        );
      }
      return reply.send(detail);
    },
  );

  app.post<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/rerun',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'project_id'])
        .where('id', '=', runId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, existing.project_id);

      const input = RerunFailedInputSchema.parse(request.body ?? {});
      const detail = await rerunTestRun(
        dbHandle.db,
        runId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.rerun',
        entityType: 'test_run',
        entityId: detail?.run.id ?? null,
        metadata: { sourceRunId: runId, total: detail?.run.stats.total ?? 0 },
      });

      return reply.code(201).send(detail);
    },
  );

  app.post<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/assign',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runId } = request.params;
      const run = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'project_id'])
        .where('id', '=', runId)
        .executeTakeFirst();
      if (!run) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, run.project_id);
      const input = BulkAssignRunItemsInputSchema.parse(request.body);
      const result = await bulkAssignRunItems(dbHandle.db, runId, input);
      return reply.send(result);
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/assignees',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const rows = await dbHandle.db
        .selectFrom('users')
        .select(['id', 'display_name', 'email', 'role'])
        .where('is_active', '=', 1)
        .where('role', 'in', ['admin', 'lead', 'tester'])
        .orderBy('display_name', 'asc')
        .execute();
      return reply.send({
        users: rows.map((u) => ({
          id: u.id,
          displayName: u.display_name,
          email: u.email,
          role: u.role,
        })),
      });
    },
  );

  app.delete<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('test_runs')
        .select(['id', 'title'])
        .where('id', '=', runId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test run not found' });
      }

      await dbHandle.db.deleteFrom('test_runs').where('id', '=', runId).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.deleted',
        entityType: 'test_run',
        entityId: runId,
        metadata: { title: existing.title },
      });

      return reply.send({ ok: true });
    },
  );

  app.get<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/report/html',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const runRow = await dbHandle.db
        .selectFrom('test_runs')
        .select('project_id')
        .where('id', '=', request.params.runId)
        .executeTakeFirst();
      if (!runRow) {
        return reply.code(404).send({ error: 'Test run not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, runRow.project_id);
      const nonce = crypto.randomBytes(16).toString('base64');
      const { html } = await generateRunHtmlReport(dbHandle.db, request.params.runId, {
        scriptNonce: nonce,
      });
      reply
        .header('Content-Type', 'text/html; charset=utf-8')
        .header(
          'Content-Security-Policy',
          `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'`,
        );
      return reply.send(html);
    },
  );

  app.patch<{ Params: { runItemId: string } }>(
    '/api/v1/run-items/:runItemId',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const input = UpdateRunItemInputSchema.parse(request.body);
      const result = await updateRunItemResult(
        dbHandle.db,
        request.params.runItemId,
        request.currentUser?.id ?? null,
        input,
      );
      return reply.send(result);
    },
  );

  app.post<{ Params: { runItemId: string } }>(
    '/api/v1/run-items/:runItemId/issues',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runItemId } = request.params;
      const input = CreateIssueLinkInputSchema.parse(request.body);

      const runItem = await dbHandle.db
        .selectFrom('run_items')
        .innerJoin('test_runs', 'test_runs.id', 'run_items.run_id')
        .select([
          'run_items.id as id',
          'run_items.test_item_id as testItemId',
          'test_runs.project_id as projectId',
        ])
        .where('run_items.id', '=', runItemId)
        .executeTakeFirst();

      if (!runItem) {
        return reply.code(404).send({ error: 'Run item not found' });
      }

      let externalUrl = input.externalUrl ?? null;
      let cachedTitle = input.cachedTitle ?? null;
      let cachedStatus = input.cachedStatus ?? null;
      let syncedAt: string | null = null;

      if (
        config &&
        (input.provider === 'youtrack' || input.provider === 'jira')
      ) {
        const integration = await dbHandle.db
          .selectFrom('integrations')
          .selectAll()
          .where('project_id', '=', runItem.projectId)
          .where('provider', '=', input.provider)
          .where('is_enabled', '=', 1)
          .executeTakeFirst();

        if (integration?.credentials_encrypted) {
          try {
            const masterKey = resolveMasterKey(config);
            const adapter = getTrackerAdapter(integration.provider, fetchFn);
            const summary = await adapter.getIssue(
              {
                provider: integration.provider,
                baseUrl: integration.base_url,
                authType: integration.auth_type === 'basic' ? 'basic' : 'bearer',
                credentials: decryptSecret(
                  integration.credentials_encrypted,
                  masterKey,
                ),
                defaultProjectKey: integration.default_project_key,
              },
              input.externalKey,
            );
            externalUrl = summary.url;
            cachedTitle = summary.title;
            cachedStatus = summary.status;
            syncedAt = new Date().toISOString();
          } catch {
            // Non-blocking: still link the key if tracker is temporarily unreachable
          }
        }
      }

      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      await dbHandle.db
        .insertInto('issue_links')
        .values({
          id,
          project_id: runItem.projectId,
          test_item_id: runItem.testItemId,
          run_item_id: runItemId,
          provider: input.provider,
          external_key: input.externalKey,
          external_url: externalUrl,
          cached_title: cachedTitle,
          cached_status: cachedStatus,
          synced_at: syncedAt,
          created_at: now,
        })
        .execute();

      return reply.code(201).send({
        issueLink: {
          id,
          provider: input.provider,
          externalKey: input.externalKey,
          externalUrl,
          cachedTitle,
          cachedStatus,
        },
      });
    },
  );

  app.post<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/issues',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId } = request.params;
      const input = CreateIssueLinkInputSchema.parse(request.body);

      const item = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'project_id'])
        .where('id', '=', itemId)
        .executeTakeFirst();

      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }

      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      await dbHandle.db
        .insertInto('issue_links')
        .values({
          id,
          project_id: item.project_id,
          test_item_id: item.id,
          run_item_id: null,
          provider: input.provider,
          external_key: input.externalKey,
          external_url: input.externalUrl ?? null,
          cached_title: input.cachedTitle ?? null,
          cached_status: input.cachedStatus ?? null,
          synced_at: null,
          created_at: now,
        })
        .execute();

      return reply.code(201).send({
        issueLink: {
          id,
          provider: input.provider,
          externalKey: input.externalKey,
          externalUrl: input.externalUrl ?? null,
          cachedTitle: input.cachedTitle ?? null,
          cachedStatus: input.cachedStatus ?? null,
        },
      });
    },
  );

  app.delete<{ Params: { issueLinkId: string } }>(
    '/api/v1/issues/:issueLinkId',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { issueLinkId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('issue_links')
        .select('id')
        .where('id', '=', issueLinkId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Issue link not found' });
      }

      await dbHandle.db.deleteFrom('issue_links').where('id', '=', issueLinkId).execute();
      return reply.send({ ok: true });
    },
  );

  // Test Plans & Run Comparison
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/plans',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const plans = await listTestPlans(dbHandle.db, projectId);
      return reply.send({ plans });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/plans',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectPermission(dbHandle.db, request.currentUser, projectId, 'runs.manage');
      const input = CreateTestPlanInputSchema.parse(request.body);
      const plan = await createTestPlan(
        dbHandle.db,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'plan.created',
        entityType: 'test_plan',
        entityId: plan.id,
        metadata: { projectId, title: plan.title },
      });
      return reply.code(201).send({ plan });
    },
  );

  app.patch<{ Params: { planId: string } }>(
    '/api/v1/plans/:planId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { planId } = request.params;
      const existingPlan = await dbHandle.db
        .selectFrom('test_plans')
        .select('project_id')
        .where('id', '=', planId)
        .executeTakeFirst();
      if (!existingPlan) {
        return reply.code(404).send({ error: 'Test plan not found' });
      }
      await assertProjectPermission(
        dbHandle.db,
        request.currentUser,
        existingPlan.project_id,
        'runs.manage',
      );
      const input = UpdateTestPlanInputSchema.parse(request.body);
      const plan = await updateTestPlan(dbHandle.db, planId, input);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'plan.updated',
        entityType: 'test_plan',
        entityId: planId,
        metadata: input,
      });
      return reply.send({ plan });
    },
  );

  app.delete<{ Params: { planId: string } }>(
    '/api/v1/plans/:planId',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { planId } = request.params;
      const existingPlan = await dbHandle.db
        .selectFrom('test_plans')
        .select('project_id')
        .where('id', '=', planId)
        .executeTakeFirst();
      if (!existingPlan) {
        return reply.code(404).send({ error: 'Test plan not found' });
      }
      await assertProjectPermission(
        dbHandle.db,
        request.currentUser,
        existingPlan.project_id,
        'runs.manage',
      );
      const { projectId } = await deleteTestPlan(dbHandle.db, planId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'plan.deleted',
        entityType: 'test_plan',
        entityId: planId,
        metadata: { projectId },
      });
      return reply.send({ ok: true });
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: { baseRunId?: string; targetRunId?: string };
  }>(
    '/api/v1/projects/:projectId/runs/compare',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const { baseRunId = '', targetRunId = '' } = request.query;
      const comparison = await compareTestRuns(
        dbHandle.db,
        projectId,
        baseRunId,
        targetRunId,
      );
      return reply.send(comparison);
    },
  );

  app.post<{ Params: { runId: string } }>(
    '/api/v1/runs/:runId/execute-api-checks',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { runId } = request.params;
      const body = z
        .object({
          environment: z.string().trim().min(1).max(64),
          itemIds: z.array(z.string().trim().min(1)).max(500).optional(),
        })
        .parse(request.body);

      const summary = await runApiChecksForRun(
        dbHandle.db,
        config!,
        runId,
        body.environment,
        body.itemIds,
      );
      return reply.send(summary);
    },
  );
}
