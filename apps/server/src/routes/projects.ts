import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CreateProjectInputSchema,
  UpdateProjectInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import type { DbHandle } from '../db/connection.js';
import type { ProjectsTable } from '../db/types.js';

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
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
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
    { preHandler: requirePermission('projects.manage') },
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
}
