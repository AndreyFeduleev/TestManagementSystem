import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  ApiSpecInputSchema,
  getTestItemApiSpec,
  upsertTestItemApiSpec,
} from '../services/apiRunnerService.js';
import { sql } from 'kysely';
import {
  BulkItemsActionInputSchema,
  CopyTestItemInputSchema,
  CreateTestItemInputSchema,
  PrioritySchema,
  TestItemKindSchema,
  TestItemStatusSchema,
  UpdateTestItemInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess, assertProjectPermission } from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import {
  allocateProjectCodes,
  copyTestItem,
  getTestItemDetail,
  syncItemTags,
} from '../services/repositoryService.js';
import {
  parseCustomFieldsJson,
  serializeCustomFieldsJson,
} from '../services/libraryService.js';
import {
  ensureInitialRevisionIfMissing,
  listTestItemRevisions,
  recordTestItemRevision,
  restoreTestItemRevision,
} from '../services/revisionService.js';

export async function registerTestItemRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/tags',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const rows = await dbHandle.db
        .selectFrom('tags')
        .select(['id', 'name'])
        .where('project_id', '=', projectId)
        .orderBy('name', 'asc')
        .execute();

      return reply.send({ tags: rows });
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: {
      suiteId?: string;
      kind?: string;
      priority?: string;
      status?: string;
      tag?: string;
      q?: string;
      cfKey?: string;
      cfValue?: string;
      deleted?: string;
      limit?: string;
      offset?: string;
    };
  }>(
    '/api/v1/projects/:projectId/items',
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

      const { suiteId, kind, priority, status, tag, q, cfKey, cfValue, deleted } = request.query;
      const showDeleted = deleted === 'true';

      const rawLimit = Number(request.query.limit ?? 50);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
        : 50;
      const rawOffset = Number(request.query.offset ?? 0);
      const offset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;

      const parsedKind = kind ? TestItemKindSchema.parse(kind) : undefined;
      const parsedPriority = priority ? PrioritySchema.parse(priority) : undefined;
      const parsedStatus = status ? TestItemStatusSchema.parse(status) : undefined;

      let baseQuery = dbHandle.db
        .selectFrom('test_items')
        .where('test_items.project_id', '=', projectId);

      baseQuery = showDeleted
        ? baseQuery.where('test_items.deleted_at', 'is not', null)
        : baseQuery.where('test_items.deleted_at', 'is', null);

      if (suiteId === 'root') {
        baseQuery = baseQuery.where('test_items.suite_id', 'is', null);
      } else if (suiteId) {
        baseQuery = baseQuery.where('test_items.suite_id', '=', suiteId);
      }

      if (parsedKind) baseQuery = baseQuery.where('test_items.kind', '=', parsedKind);
      if (parsedPriority) baseQuery = baseQuery.where('test_items.priority', '=', parsedPriority);
      if (parsedStatus) baseQuery = baseQuery.where('test_items.status', '=', parsedStatus);

      if (tag && tag.trim().length > 0) {
        const normalizedTag = tag.trim().toLowerCase();
        baseQuery = baseQuery.where((eb) =>
          eb.exists(
            eb
              .selectFrom('test_item_tags')
              .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
              .select('test_item_tags.test_item_id')
              .whereRef('test_item_tags.test_item_id', '=', 'test_items.id')
              .where('tags.project_id', '=', projectId)
              .where('tags.name', '=', normalizedTag),
          ),
        );
      }

      if (q && q.trim().length > 0) {
        const pattern = `%${q.trim().toLowerCase()}%`;
        baseQuery = baseQuery.where((eb) =>
          eb.or([
            eb(sql`LOWER(test_items.title)`, 'like', pattern),
            eb(sql`LOWER(test_items.code)`, 'like', pattern),
          ]),
        );
      }

      const [countRow, rows] = await Promise.all([
        baseQuery
          .select(({ fn }) => fn.countAll<number>().as('total'))
          .executeTakeFirst(),
        baseQuery
          .selectAll('test_items')
          .orderBy('test_items.position', 'asc')
          .orderBy('test_items.created_at', 'asc')
          .limit(limit)
          .offset(offset)
          .execute(),
      ]);

      const total = Number(countRow?.total ?? 0);
      if (rows.length === 0) {
        return reply.send({ items: [], total });
      }

      const itemIds = rows.map((r) => r.id);
      const [tagRows, stepCounts, checklistCounts] = await Promise.all([
        dbHandle.db
          .selectFrom('test_item_tags')
          .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
          .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
          .where('test_item_tags.test_item_id', 'in', itemIds)
          .orderBy('tags.name', 'asc')
          .execute(),
        dbHandle.db
          .selectFrom('test_steps')
          .select('test_item_id')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('test_item_id', 'in', itemIds)
          .groupBy('test_item_id')
          .execute(),
        dbHandle.db
          .selectFrom('checklist_items')
          .select('test_item_id')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('test_item_id', 'in', itemIds)
          .groupBy('test_item_id')
          .execute(),
      ]);

      const tagsByItem = new Map<string, string[]>();
      for (const t of tagRows) {
        const list = tagsByItem.get(t.itemId) ?? [];
        list.push(t.name);
        tagsByItem.set(t.itemId, list);
      }
      const stepCountMap = new Map(stepCounts.map((s) => [s.test_item_id, Number(s.count)]));
      const checklistCountMap = new Map(
        checklistCounts.map((c) => [c.test_item_id, Number(c.count)]),
      );

      const items = rows
        .map((row) => ({
          id: row.id,
          projectId: row.project_id,
          suiteId: row.suite_id,
          code: row.code,
          kind: row.kind,
          title: row.title,
          description: row.description,
          preconditions: row.preconditions,
          priority: row.priority,
          status: row.status,
          automationStatus: row.automation_status,
          position: row.position,
          deletedAt: row.deleted_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
          tags: tagsByItem.get(row.id) ?? [],
          customFields: parseCustomFieldsJson(row.custom_fields_json),
          stepCount: stepCountMap.get(row.id) ?? 0,
          checklistItemCount: checklistCountMap.get(row.id) ?? 0,
        }))
        .filter((it) => {
          if (!cfKey || !cfValue) return true;
          const actual = it.customFields[cfKey];
          if (actual === undefined) return false;
          return String(actual).toLowerCase().includes(cfValue.trim().toLowerCase());
        });

      return reply.send({ items, total: cfKey && cfValue ? items.length : total });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/items',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectPermission(dbHandle.db, request.currentUser, projectId, 'items.write');
      const input = CreateTestItemInputSchema.parse(request.body);

      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const suiteId = input.suiteId ?? null;
      if (suiteId) {
        const suite = await dbHandle.db
          .selectFrom('suites')
          .select('id')
          .where('id', '=', suiteId)
          .where('project_id', '=', projectId)
          .executeTakeFirst();
        if (!suite) {
          return reply.code(400).send({ error: 'Suite does not belong to project' });
        }
      }

      const itemId = await dbHandle.db.transaction().execute(async (trx) => {
        const [code] = await allocateProjectCodes(trx, projectId, 1);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const actorId = request.currentUser?.id ?? null;

        let posQuery = trx
          .selectFrom('test_items')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('project_id', '=', projectId)
          .where('deleted_at', 'is', null);
        posQuery = suiteId
          ? posQuery.where('suite_id', '=', suiteId)
          : posQuery.where('suite_id', 'is', null);
        const posRow = await posQuery.executeTakeFirst();

        await trx
          .insertInto('test_items')
          .values({
            id,
            project_id: projectId,
            suite_id: suiteId,
            code: code!,
            kind: input.kind,
            title: input.title,
            description: input.description ?? null,
            preconditions: input.preconditions ?? null,
            priority: input.priority,
            status: input.status,
            automation_status: input.automationStatus,
            position: Number(posRow?.count ?? 0),
            custom_fields_json: serializeCustomFieldsJson(input.customFields),
            deleted_at: null,
            created_by: actorId,
            updated_by: actorId,
            created_at: now,
            updated_at: now,
          })
          .execute();

        if (input.kind === 'case' && input.steps && input.steps.length > 0) {
          await trx
            .insertInto('test_steps')
            .values(
              input.steps.map((s, idx) => ({
                id: crypto.randomUUID(),
                test_item_id: id,
                position: idx,
                action: s.action,
                expected_result: s.expectedResult,
                shared_step_id: s.sharedStepId ?? null,
              })),
            )
            .execute();
        }

        if (
          input.kind === 'checklist' &&
          input.checklistItems &&
          input.checklistItems.length > 0
        ) {
          await trx
            .insertInto('checklist_items')
            .values(
              input.checklistItems.map((c, idx) => ({
                id: crypto.randomUUID(),
                test_item_id: id,
                section: c.section ?? null,
                position: idx,
                title: c.title,
                expected_hint: c.expectedHint ?? null,
              })),
            )
            .execute();
        }

        await syncItemTags(trx, projectId, id, input.tags);
        await recordTestItemRevision(trx, id, actorId, 'created');
        return id;
      });

      const item = await getTestItemDetail(dbHandle.db, itemId);
      return reply.code(201).send({ item });
    },
  );

  app.get<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const item = await getTestItemDetail(dbHandle.db, request.params.itemId);
      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, item.projectId);
      return reply.send({ item });
    },
  );

  app.patch<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId } = request.params;
      const input = UpdateTestItemInputSchema.parse(request.body);

      const existing = await dbHandle.db
        .selectFrom('test_items')
        .selectAll()
        .where('id', '=', itemId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      if (existing.deleted_at !== null) {
        return reply.code(400).send({ error: 'Cannot edit a deleted item; restore it first' });
      }

      if (input.suiteId !== undefined && input.suiteId !== null) {
        const suite = await dbHandle.db
          .selectFrom('suites')
          .select('id')
          .where('id', '=', input.suiteId)
          .where('project_id', '=', existing.project_id)
          .executeTakeFirst();
        if (!suite) {
          return reply.code(400).send({ error: 'Suite does not belong to project' });
        }
      }

      await dbHandle.db.transaction().execute(async (trx) => {
        await ensureInitialRevisionIfMissing(
          trx,
          itemId,
          existing.updated_by ?? existing.created_by,
        );

        const updates: {
          suite_id?: string | null;
          title?: string;
          description?: string | null;
          preconditions?: string | null;
          priority?: typeof existing.priority;
          status?: typeof existing.status;
          automation_status?: typeof existing.automation_status;
          position?: number;
          custom_fields_json?: string | null;
          updated_by: string | null;
          updated_at: string;
        } = {
          updated_by: request.currentUser?.id ?? null,
          updated_at: new Date().toISOString(),
        };

        if (input.suiteId !== undefined) updates.suite_id = input.suiteId;
        if (input.title !== undefined) updates.title = input.title;
        if (input.description !== undefined) updates.description = input.description;
        if (input.preconditions !== undefined) updates.preconditions = input.preconditions;
        if (input.priority !== undefined) updates.priority = input.priority;
        if (input.status !== undefined) updates.status = input.status;
        if (input.automationStatus !== undefined)
          updates.automation_status = input.automationStatus;
        if (input.position !== undefined) updates.position = input.position;
        if (input.customFields !== undefined) {
          updates.custom_fields_json = serializeCustomFieldsJson(input.customFields);
        }

        await trx.updateTable('test_items').set(updates).where('id', '=', itemId).execute();

        if (existing.kind === 'case' && input.steps !== undefined) {
          await trx.deleteFrom('test_steps').where('test_item_id', '=', itemId).execute();
          if (input.steps.length > 0) {
            await trx
              .insertInto('test_steps')
              .values(
                input.steps.map((s, idx) => ({
                  id: crypto.randomUUID(),
                  test_item_id: itemId,
                  position: idx,
                  action: s.action,
                  expected_result: s.expectedResult,
                  shared_step_id: s.sharedStepId ?? null,
                })),
              )
              .execute();
          }
        }

        if (existing.kind === 'checklist' && input.checklistItems !== undefined) {
          await trx.deleteFrom('checklist_items').where('test_item_id', '=', itemId).execute();
          if (input.checklistItems.length > 0) {
            await trx
              .insertInto('checklist_items')
              .values(
                input.checklistItems.map((c, idx) => ({
                  id: crypto.randomUUID(),
                  test_item_id: itemId,
                  section: c.section ?? null,
                  position: idx,
                  title: c.title,
                  expected_hint: c.expectedHint ?? null,
                })),
              )
              .execute();
          }
        }

        if (input.tags !== undefined) {
          await syncItemTags(trx, existing.project_id, itemId, input.tags);
        }

        await recordTestItemRevision(trx, itemId, request.currentUser?.id ?? null, 'updated');
      });

      const item = await getTestItemDetail(dbHandle.db, itemId);
      return reply.send({ item });
    },
  );

  app.post<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/copy',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const input = CopyTestItemInputSchema.parse(request.body ?? {});
      const item = await copyTestItem(
        dbHandle.db,
        request.params.itemId,
        request.currentUser?.id ?? null,
        input,
      );
      return reply.code(201).send({ item });
    },
  );

  app.delete<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'code', 'deleted_at'])
        .where('id', '=', itemId)
        .executeTakeFirst();

      if (!existing || existing.deleted_at !== null) {
        return reply.code(404).send({ error: 'Test item not found' });
      }

      const now = new Date().toISOString();
      await dbHandle.db
        .updateTable('test_items')
        .set({
          deleted_at: now,
          updated_by: request.currentUser?.id ?? null,
          updated_at: now,
        })
        .where('id', '=', itemId)
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'test_item.trashed',
        entityType: 'test_item',
        entityId: itemId,
        metadata: { code: existing.code },
      });

      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/restore',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'deleted_at'])
        .where('id', '=', itemId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      if (existing.deleted_at === null) {
        return reply.code(400).send({ error: 'Test item is not in trash' });
      }

      await dbHandle.db
        .updateTable('test_items')
        .set({
          deleted_at: null,
          updated_by: request.currentUser?.id ?? null,
          updated_at: new Date().toISOString(),
        })
        .where('id', '=', itemId)
        .execute();

      const item = await getTestItemDetail(dbHandle.db, itemId);
      return reply.send({ item });
    },
  );

  app.delete<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/purge',
    { preHandler: requirePermission('items.purge') },
    async (request, reply) => {
      const { itemId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'code'])
        .where('id', '=', itemId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Test item not found' });
      }

      await dbHandle.db.deleteFrom('test_items').where('id', '=', itemId).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'test_item.purged',
        entityType: 'test_item',
        entityId: itemId,
        metadata: { code: existing.code },
      });

      return reply.send({ ok: true });
    },
  );

  app.get<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/revisions',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const itemRow = await dbHandle.db
        .selectFrom('test_items')
        .select('project_id')
        .where('id', '=', request.params.itemId)
        .executeTakeFirst();
      if (!itemRow) {
        return reply.code(404).send({ error: 'Test item not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, itemRow.project_id);
      const revisions = await listTestItemRevisions(dbHandle.db, request.params.itemId);
      return reply.send({ revisions });
    },
  );

  app.post<{ Params: { itemId: string; revisionId: string } }>(
    '/api/v1/items/:itemId/revisions/:revisionId/restore',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId, revisionId } = request.params;
      const { restoredFromVersion, newVersion } = await restoreTestItemRevision(
        dbHandle.db,
        itemId,
        revisionId,
        request.currentUser?.id ?? null,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'item.revision_restored',
        entityType: 'test_item',
        entityId: itemId,
        metadata: { restoredFromVersion, newVersion },
      });

      const item = await getTestItemDetail(dbHandle.db, itemId);
      return reply.send({ item, restoredFromVersion, newVersion });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/items/bulk',
    { preHandler: requirePermission('items.write') },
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

      const input = BulkItemsActionInputSchema.parse(request.body);
      const uniqueIds = Array.from(new Set(input.itemIds));

      const matched = await dbHandle.db
        .selectFrom('test_items')
        .select(['id'])
        .where('project_id', '=', projectId)
        .where('deleted_at', 'is', null)
        .where('id', 'in', uniqueIds)
        .execute();

      if (matched.length === 0) {
        return reply.send({ affected: 0 });
      }

      const matchedIds = matched.map((r) => r.id);
      const now = new Date().toISOString();

      if (input.action === 'move') {
        const targetSuiteId = input.suiteId ?? null;
        if (targetSuiteId !== null) {
          const suite = await dbHandle.db
            .selectFrom('suites')
            .select('id')
            .where('id', '=', targetSuiteId)
            .where('project_id', '=', projectId)
            .executeTakeFirst();
          if (!suite) {
            return reply.code(404).send({ error: 'Suite not found in project' });
          }
        }
        await dbHandle.db
          .updateTable('test_items')
          .set({ suite_id: targetSuiteId, updated_at: now })
          .where('id', 'in', matchedIds)
          .execute();
      } else if (input.action === 'set_priority') {
        if (!input.priority) {
          return reply.code(400).send({ error: 'priority is required for set_priority action' });
        }
        await dbHandle.db
          .updateTable('test_items')
          .set({ priority: input.priority, updated_at: now })
          .where('id', 'in', matchedIds)
          .execute();
      } else if (input.action === 'add_tags') {
        if (!input.tags || input.tags.length === 0) {
          return reply.code(400).send({ error: 'tags are required for add_tags action' });
        }
        const existingTagRows = await dbHandle.db
          .selectFrom('test_item_tags')
          .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
          .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
          .where('test_item_tags.test_item_id', 'in', matchedIds)
          .execute();

        const existingByItem = new Map<string, string[]>();
        for (const row of existingTagRows) {
          const list = existingByItem.get(row.itemId) ?? [];
          list.push(row.name);
          existingByItem.set(row.itemId, list);
        }

        await dbHandle.db.transaction().execute(async (trx) => {
          for (const id of matchedIds) {
            const merged = Array.from(
              new Set([...(existingByItem.get(id) ?? []), ...input.tags!]),
            );
            await syncItemTags(trx, projectId, id, merged);
          }
          await trx
            .updateTable('test_items')
            .set({ updated_at: now })
            .where('id', 'in', matchedIds)
            .execute();
        });
      } else if (input.action === 'trash') {
        await dbHandle.db
          .updateTable('test_items')
          .set({ deleted_at: now, updated_at: now })
          .where('id', 'in', matchedIds)
          .execute();
      }

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: `items.bulk_${input.action}`,
        entityType: 'project',
        entityId: projectId,
        metadata: { count: matchedIds.length, suiteId: input.suiteId, priority: input.priority },
      });

      return reply.send({ affected: matchedIds.length });
    },
  );

  app.get<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/api-spec',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const spec = await getTestItemApiSpec(dbHandle.db, request.params.itemId);
      return reply.send({ apiSpec: spec });
    },
  );

  app.put<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/api-spec',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const input = ApiSpecInputSchema.parse(request.body);
      const spec = await upsertTestItemApiSpec(dbHandle.db, request.params.itemId, input);
      return reply.send({ apiSpec: spec });
    },
  );
}
