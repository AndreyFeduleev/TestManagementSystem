import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CopySuiteInputSchema,
  CreateSuiteInputSchema,
  ReorderSuitesInputSchema,
  UpdateSuiteInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import type { SuitesTable } from '../db/types.js';
import { copySuiteTree, wouldCreateSuiteCycle } from '../services/repositoryService.js';

function serializeSuite(row: SuitesTable, itemCount: number) {
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    title: row.title,
    description: row.description,
    position: row.position,
    itemCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function registerSuiteRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/suites',
    { preHandler: requirePermission('items.read') },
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

      const [rows, itemCounts] = await Promise.all([
        dbHandle.db
          .selectFrom('suites')
          .selectAll()
          .where('project_id', '=', projectId)
          .orderBy('position', 'asc')
          .orderBy('created_at', 'asc')
          .execute(),
        dbHandle.db
          .selectFrom('test_items')
          .select(['suite_id'])
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('project_id', '=', projectId)
          .where('deleted_at', 'is', null)
          .where('suite_id', 'is not', null)
          .groupBy('suite_id')
          .execute(),
      ]);

      const countMap = new Map(
        itemCounts
          .filter((r) => r.suite_id !== null)
          .map((r) => [r.suite_id as string, Number(r.count)]),
      );

      return reply.send({
        suites: rows.map((row) => serializeSuite(row, countMap.get(row.id) ?? 0)),
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/suites',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = CreateSuiteInputSchema.parse(request.body);

      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const parentId = input.parentId ?? null;
      if (parentId) {
        const parent = await dbHandle.db
          .selectFrom('suites')
          .select('id')
          .where('id', '=', parentId)
          .where('project_id', '=', projectId)
          .executeTakeFirst();

        if (!parent) {
          return reply.code(400).send({ error: 'Parent suite does not belong to project' });
        }
      }

      let position = input.position;
      if (position === undefined) {
        let countQuery = dbHandle.db
          .selectFrom('suites')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('project_id', '=', projectId);
        countQuery = parentId
          ? countQuery.where('parent_id', '=', parentId)
          : countQuery.where('parent_id', 'is', null);
        const countRow = await countQuery.executeTakeFirst();
        position = Number(countRow?.count ?? 0);
      }

      const now = new Date().toISOString();
      const row: SuitesTable = {
        id: crypto.randomUUID(),
        project_id: projectId,
        parent_id: parentId,
        title: input.title,
        description: input.description ?? null,
        position,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('suites').values(row).execute();
      return reply.code(201).send({ suite: serializeSuite(row, 0) });
    },
  );

  app.patch<{ Params: { suiteId: string } }>(
    '/api/v1/suites/:suiteId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { suiteId } = request.params;
      const input = UpdateSuiteInputSchema.parse(request.body);

      const existing = await dbHandle.db
        .selectFrom('suites')
        .selectAll()
        .where('id', '=', suiteId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Suite not found' });
      }

      if (input.parentId !== undefined) {
        if (input.parentId !== null) {
          const parent = await dbHandle.db
            .selectFrom('suites')
            .select('id')
            .where('id', '=', input.parentId)
            .where('project_id', '=', existing.project_id)
            .executeTakeFirst();
          if (!parent) {
            return reply.code(400).send({ error: 'Parent suite does not belong to project' });
          }
          if (await wouldCreateSuiteCycle(dbHandle.db, existing.project_id, suiteId, input.parentId)) {
            return reply.code(400).send({ error: 'Cannot move suite into its own descendant' });
          }
        }
      }

      const updates: {
        parent_id?: string | null;
        title?: string;
        description?: string | null;
        position?: number;
        updated_at: string;
      } = {
        updated_at: new Date().toISOString(),
      };

      if (input.parentId !== undefined) updates.parent_id = input.parentId;
      if (input.title !== undefined) updates.title = input.title;
      if (input.description !== undefined) updates.description = input.description;
      if (input.position !== undefined) updates.position = input.position;

      await dbHandle.db.updateTable('suites').set(updates).where('id', '=', suiteId).execute();

      const updated = await dbHandle.db
        .selectFrom('suites')
        .selectAll()
        .where('id', '=', suiteId)
        .executeTakeFirstOrThrow();

      const countRow = await dbHandle.db
        .selectFrom('test_items')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .where('suite_id', '=', suiteId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();

      return reply.send({ suite: serializeSuite(updated, Number(countRow?.count ?? 0)) });
    },
  );

  app.post<{ Params: { suiteId: string } }>(
    '/api/v1/suites/:suiteId/copy',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { suiteId } = request.params;
      const input = CopySuiteInputSchema.parse(request.body ?? {});

      const result = await copySuiteTree(
        dbHandle.db,
        suiteId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'suite.copied',
        entityType: 'suite',
        entityId: result.rootSuite.id,
        metadata: {
          sourceSuiteId: suiteId,
          copiedSuiteCount: result.copiedSuiteCount,
          copiedItemCount: result.copiedItemCount,
        },
      });

      return reply.code(201).send({
        suite: serializeSuite(result.rootSuite, 0),
        copiedSuiteCount: result.copiedSuiteCount,
        copiedItemCount: result.copiedItemCount,
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/suites/reorder',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const input = ReorderSuitesInputSchema.parse(request.body);

      const suite = await dbHandle.db
        .selectFrom('suites')
        .selectAll()
        .where('id', '=', input.suiteId)
        .where('project_id', '=', projectId)
        .executeTakeFirst();

      if (!suite) {
        return reply.code(404).send({ error: 'Suite not found in project' });
      }

      if (input.targetParentId !== null) {
        if (input.targetParentId === input.suiteId) {
          return reply.code(400).send({ error: 'Cannot move suite into itself' });
        }
        const parent = await dbHandle.db
          .selectFrom('suites')
          .select('id')
          .where('id', '=', input.targetParentId)
          .where('project_id', '=', projectId)
          .executeTakeFirst();
        if (!parent) {
          return reply.code(400).send({ error: 'Target parent suite not found in project' });
        }
        if (await wouldCreateSuiteCycle(dbHandle.db, projectId, input.suiteId, input.targetParentId)) {
          return reply.code(400).send({ error: 'Cannot move suite into its own descendant' });
        }
      }

      const now = new Date().toISOString();
      await dbHandle.db.transaction().execute(async (trx) => {
        let siblingsQuery = trx
          .selectFrom('suites')
          .select(['id', 'position'])
          .where('project_id', '=', projectId)
          .where('id', '!=', input.suiteId)
          .orderBy('position', 'asc')
          .orderBy('created_at', 'asc');

        siblingsQuery = input.targetParentId
          ? siblingsQuery.where('parent_id', '=', input.targetParentId)
          : siblingsQuery.where('parent_id', 'is', null);

        const siblings = await siblingsQuery.execute();
        const orderedIds = siblings.map((s) => s.id);
        const clampedPos = Math.min(Math.max(input.position, 0), orderedIds.length);
        orderedIds.splice(clampedPos, 0, input.suiteId);

        for (let idx = 0; idx < orderedIds.length; idx++) {
          const id = orderedIds[idx]!;
          await trx
            .updateTable('suites')
            .set({
              ...(id === input.suiteId ? { parent_id: input.targetParentId } : {}),
              position: idx,
              updated_at: now,
            })
            .where('id', '=', id)
            .execute();
        }
      });

      return reply.send({ ok: true });
    },
  );

  app.delete<{ Params: { suiteId: string } }>(
    '/api/v1/suites/:suiteId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { suiteId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('suites')
        .select('id')
        .where('id', '=', suiteId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Suite not found' });
      }

      await dbHandle.db.deleteFrom('suites').where('id', '=', suiteId).execute();
      return reply.send({ ok: true });
    },
  );
}
