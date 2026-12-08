import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CopyProjectInputSchema,
  CreateProjectInputSchema,
  UpdateProjectInputSchema,
  UpdateProjectMembersInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import {
  assertProjectAccess,
  assertProjectPermission,
  getAccessibleProjectIds,
} from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import type { ProjectsTable } from '../db/types.js';
import { recordTestItemRevision } from '../services/revisionService.js';
import { syncItemTags } from '../services/repositoryService.js';
import { getProjectDashboard } from '../services/dashboardService.js';

async function serializeProjectWithCounts(
  dbHandle: DbHandle,
  project: ProjectsTable,
) {
  const [itemCounts, runCountRow] = await Promise.all([
    dbHandle.db
      .selectFrom('test_items')
      .select(['kind'])
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('project_id', '=', project.id)
      .where('deleted_at', 'is', null)
      .groupBy('kind')
      .execute(),
    dbHandle.db
      .selectFrom('test_runs')
      .select(({ fn }) => fn.countAll<number>().as('count'))
      .where('project_id', '=', project.id)
      .where('status', '=', 'open')
      .executeTakeFirst(),
  ]);

  let caseCount = 0;
  let checklistCount = 0;
  for (const row of itemCounts) {
    if (row.kind === 'case') caseCount = Number(row.count);
    if (row.kind === 'checklist') checklistCount = Number(row.count);
  }

  return {
    id: project.id,
    key: project.key,
    name: project.name,
    description: project.description,
    isArchived: project.is_archived === 1,
    caseCount,
    checklistCount,
    activeRunCount: Number(runCountRow?.count ?? 0),
    createdAt: project.created_at,
    updatedAt: project.updated_at,
  };
}

export async function registerProjectRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  app.get<{ Querystring: { includeArchived?: string } }>(
    '/api/v1/projects',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const includeArchived = request.query.includeArchived === 'true';

      let query = dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .orderBy('created_at', 'asc');

      if (!includeArchived) {
        query = query.where('is_archived', '=', 0);
      }

      const allowedIds = await getAccessibleProjectIds(dbHandle.db, request.currentUser);
      if (allowedIds !== null) {
        if (allowedIds.length === 0) {
          return reply.send({ projects: [] });
        }
        query = query.where('id', 'in', allowedIds);
      }

      const rows = await query.execute();
      const projects = await Promise.all(
        rows.map((p) => serializeProjectWithCounts(dbHandle, p)),
      );

      return reply.send({ projects });
    },
  );

  app.post(
    '/api/v1/projects',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const input = CreateProjectInputSchema.parse(request.body);
      const key = input.key.toUpperCase();

      const existing = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('key', '=', key)
        .executeTakeFirst();

      if (existing) {
        return reply.code(409).send({ error: `Project key '${key}' already exists` });
      }

      const now = new Date().toISOString();
      const projectRow: ProjectsTable = {
        id: crypto.randomUUID(),
        key,
        name: input.name,
        description: input.description ?? null,
        next_item_seq: 1,
        is_archived: 0,
        created_by: request.currentUser?.id ?? null,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('projects').values(projectRow).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'project.created',
        entityType: 'project',
        entityId: projectRow.id,
        metadata: { key, name: input.name },
      });

      const project = await serializeProjectWithCounts(dbHandle, projectRow);
      return reply.code(201).send({ project });
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const row = await dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', request.params.projectId)
        .executeTakeFirst();

      if (!row) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      return reply.send({ project: await serializeProjectWithCounts(dbHandle, row) });
    },
  );

  app.patch<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectPermission(dbHandle.db, request.currentUser, projectId, 'projects.edit');
      const input = UpdateProjectInputSchema.parse(request.body);

      const existing = await dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const updates: {
        name?: string;
        description?: string | null;
        is_archived?: number;
        updated_at: string;
      } = {
        updated_at: new Date().toISOString(),
      };

      if (input.name !== undefined) updates.name = input.name;
      if (input.description !== undefined) updates.description = input.description;
      if (input.isArchived !== undefined) updates.is_archived = input.isArchived ? 1 : 0;

      await dbHandle.db
        .updateTable('projects')
        .set(updates)
        .where('id', '=', projectId)
        .execute();

      const updated = await dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', projectId)
        .executeTakeFirstOrThrow();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'project.updated',
        entityType: 'project',
        entityId: projectId,
        metadata: updates,
      });

      return reply.send({ project: await serializeProjectWithCounts(dbHandle, updated) });
    },
  );

  app.delete<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId',
    { preHandler: requirePermission('projects.delete') },
    async (request, reply) => {
      const { projectId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('projects')
        .select(['id', 'key'])
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      await dbHandle.db.deleteFrom('projects').where('id', '=', projectId).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'project.deleted',
        entityType: 'project',
        entityId: projectId,
        metadata: { key: existing.key },
      });

      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/copy',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = CopyProjectInputSchema.parse(request.body);
      const newKey = input.key.toUpperCase();

      const source = await dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!source) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const dup = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('key', '=', newKey)
        .executeTakeFirst();

      if (dup) {
        return reply.code(409).send({ error: `Project key '${newKey}' already exists` });
      }

      const newProjectId = crypto.randomUUID();
      const now = new Date().toISOString();
      const actorId = request.currentUser?.id ?? null;

      await dbHandle.db.transaction().execute(async (trx) => {
        const [suites, items] = await Promise.all([
          trx
            .selectFrom('suites')
            .selectAll()
            .where('project_id', '=', projectId)
            .orderBy('position', 'asc')
            .execute(),
          trx
            .selectFrom('test_items')
            .selectAll()
            .where('project_id', '=', projectId)
            .where('deleted_at', 'is', null)
            .orderBy('position', 'asc')
            .orderBy('created_at', 'asc')
            .execute(),
        ]);

        const newProjectRow: ProjectsTable = {
          id: newProjectId,
          key: newKey,
          name: input.name,
          description: input.description ?? source.description,
          next_item_seq: items.length + 1,
          is_archived: 0,
          created_by: actorId,
          created_at: now,
          updated_at: now,
        };
        await trx.insertInto('projects').values(newProjectRow).execute();

        // Topologically clone suites preserving parent_id
        const suiteIdMap = new Map<string, string>();
        const remaining = [...suites];
        while (remaining.length > 0) {
          let progressed = false;
          for (let i = 0; i < remaining.length; i++) {
            const s = remaining[i]!;
            if (s.parent_id === null || suiteIdMap.has(s.parent_id)) {
              const newSuiteId = crypto.randomUUID();
              suiteIdMap.set(s.id, newSuiteId);
              await trx
                .insertInto('suites')
                .values({
                  id: newSuiteId,
                  project_id: newProjectId,
                  parent_id: s.parent_id ? (suiteIdMap.get(s.parent_id) ?? null) : null,
                  title: s.title,
                  description: s.description,
                  position: s.position,
                  created_at: now,
                  updated_at: now,
                })
                .execute();
              remaining.splice(i, 1);
              i--;
              progressed = true;
            }
          }
          if (!progressed) break;
        }

        if (items.length > 0) {
          const itemIds = items.map((i) => i.id);
          const [steps, checklistItems, tagLinks] = await Promise.all([
            trx.selectFrom('test_steps').selectAll().where('test_item_id', 'in', itemIds).orderBy('position', 'asc').execute(),
            trx.selectFrom('checklist_items').selectAll().where('test_item_id', 'in', itemIds).orderBy('position', 'asc').execute(),
            trx
              .selectFrom('test_item_tags')
              .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
              .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
              .where('test_item_tags.test_item_id', 'in', itemIds)
              .execute(),
          ]);

          const stepsByItem = new Map<string, typeof steps>();
          for (const st of steps) {
            const arr = stepsByItem.get(st.test_item_id) ?? [];
            arr.push(st);
            stepsByItem.set(st.test_item_id, arr);
          }
          const chkByItem = new Map<string, typeof checklistItems>();
          for (const c of checklistItems) {
            const arr = chkByItem.get(c.test_item_id) ?? [];
            arr.push(c);
            chkByItem.set(c.test_item_id, arr);
          }
          const tagsByItem = new Map<string, string[]>();
          for (const tl of tagLinks) {
            const arr = tagsByItem.get(tl.itemId) ?? [];
            arr.push(tl.name);
            tagsByItem.set(tl.itemId, arr);
          }

          for (let idx = 0; idx < items.length; idx++) {
            const it = items[idx]!;
            const newItemId = crypto.randomUUID();
            await trx
              .insertInto('test_items')
              .values({
                id: newItemId,
                project_id: newProjectId,
                suite_id: it.suite_id ? (suiteIdMap.get(it.suite_id) ?? null) : null,
                code: `${newKey}-${idx + 1}`,
                kind: it.kind,
                title: it.title,
                description: it.description,
                preconditions: it.preconditions,
                priority: it.priority,
                status: it.status,
                automation_status: it.automation_status,
                position: it.position,
                deleted_at: null,
                created_by: actorId,
                updated_by: actorId,
                created_at: now,
                updated_at: now,
              })
              .execute();

            const itemSteps = stepsByItem.get(it.id) ?? [];
            if (itemSteps.length > 0) {
              await trx
                .insertInto('test_steps')
                .values(
                  itemSteps.map((s) => ({
                    id: crypto.randomUUID(),
                    test_item_id: newItemId,
                    position: s.position,
                    action: s.action,
                    expected_result: s.expected_result,
                  })),
                )
                .execute();
            }

            const itemChk = chkByItem.get(it.id) ?? [];
            if (itemChk.length > 0) {
              await trx
                .insertInto('checklist_items')
                .values(
                  itemChk.map((c) => ({
                    id: crypto.randomUUID(),
                    test_item_id: newItemId,
                    section: c.section,
                    position: c.position,
                    title: c.title,
                    expected_hint: c.expected_hint,
                  })),
                )
                .execute();
            }

            const itemTags = tagsByItem.get(it.id) ?? [];
            if (itemTags.length > 0) {
              await syncItemTags(trx, newProjectId, newItemId, itemTags);
            }

            await recordTestItemRevision(trx, newItemId, actorId, 'created');
          }
        }
      });

      await recordAuditEvent(dbHandle.db, {
        actorUserId: actorId,
        action: 'project.copied',
        entityType: 'project',
        entityId: newProjectId,
        metadata: { sourceProjectId: projectId, key: newKey, name: input.name },
      });

      const createdRow = await dbHandle.db
        .selectFrom('projects')
        .selectAll()
        .where('id', '=', newProjectId)
        .executeTakeFirstOrThrow();

      return reply.code(201).send({ project: await serializeProjectWithCounts(dbHandle, createdRow) });
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/members',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();
      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const [members, nonAdminUsers] = await Promise.all([
        dbHandle.db
          .selectFrom('project_members')
          .select(['user_id', 'role'])
          .where('project_id', '=', projectId)
          .execute(),
        dbHandle.db
          .selectFrom('users')
          .select(['id', 'email', 'display_name', 'role', 'is_active'])
          .where('role', '!=', 'admin')
          .orderBy('display_name', 'asc')
          .execute(),
      ]);

      const serializedUsers = nonAdminUsers.map((u) => ({
        id: u.id,
        email: u.email,
        displayName: u.display_name,
        role: u.role,
        isActive: u.is_active === 1,
      }));

      return reply.send({
        memberIds: members.map((m) => m.user_id),
        members: members.map((m) => ({ userId: m.user_id, role: m.role })),
        users: serializedUsers,
        viewers: serializedUsers.filter((u) => u.role === 'viewer'),
      });
    },
  );

  app.put<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/members',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = UpdateProjectMembersInputSchema.parse(request.body);
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();
      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      let resolvedMembers: { userId: string; role: 'lead' | 'tester' | 'viewer' }[] = [];
      if (input.members && input.members.length > 0) {
        const seen = new Set<string>();
        for (const m of input.members) {
          if (seen.has(m.userId)) continue;
          seen.add(m.userId);
          resolvedMembers.push(m);
        }
      } else if (input.userIds && input.userIds.length > 0) {
        const uniqueIds = Array.from(new Set(input.userIds));
        const userRows = await dbHandle.db
          .selectFrom('users')
          .select(['id', 'role'])
          .where('id', 'in', uniqueIds)
          .execute();
        const roleById = new Map(userRows.map((u) => [u.id, u.role]));
        resolvedMembers = uniqueIds.map((uid) => {
          const r = roleById.get(uid);
          const safeRole = r === 'lead' || r === 'tester' || r === 'viewer' ? r : 'viewer';
          return { userId: uid, role: safeRole };
        });
      }

      const uniqueIds = resolvedMembers.map((m) => m.userId);
      const now = new Date().toISOString();

      await dbHandle.db.transaction().execute(async (trx) => {
        await trx.deleteFrom('project_members').where('project_id', '=', projectId).execute();
        if (resolvedMembers.length > 0) {
          await trx
            .insertInto('project_members')
            .values(
              resolvedMembers.map((m) => ({
                project_id: projectId,
                user_id: m.userId,
                role: m.role,
                created_at: now,
              })),
            )
            .execute();
        }
      });

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'project.members_updated',
        entityType: 'project',
        entityId: projectId,
        metadata: { userIds: uniqueIds },
      });

      return reply.send({ memberIds: uniqueIds });
    },
  );

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/dashboard',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const dashboard = await getProjectDashboard(dbHandle.db, projectId);
      return reply.send(dashboard);
    },
  );
}
