import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CreateUserInputSchema,
  UpdateUserInputSchema,
  type AuditEvent,
} from '@testfed/shared';
import type { DbHandle } from '../db/connection.js';
import { recordAuditEvent } from '../auth/audit.js';
import { hashPassword } from '../auth/password.js';
import { requirePermission, toPublicUser } from '../auth/plugin.js';

export async function registerUserRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  app.get(
    '/api/v1/users',
    { preHandler: requirePermission('users.manage') },
    async (_request, reply) => {
      const rows = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .orderBy('created_at', 'asc')
        .execute();

      return reply.send({ users: rows.map(toPublicUser) });
    },
  );

  app.post(
    '/api/v1/users',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const input = CreateUserInputSchema.parse(request.body);
      const email = input.email.toLowerCase();

      const existing = await dbHandle.db
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirst();

      if (existing) {
        return reply.code(409).send({ error: 'User with this email already exists' });
      }

      const now = new Date().toISOString();
      const userId = crypto.randomUUID();
      const userRow = {
        id: userId,
        email,
        password_hash: await hashPassword(input.password),
        display_name: input.displayName,
        role: input.role,
        auth_provider: 'local',
        external_subject: null,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('users').values(userRow).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        metadata: { email, role: input.role },
      });

      return reply.code(201).send({ user: toPublicUser(userRow) });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/v1/users/:id',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const { id } = request.params;
      const input = UpdateUserInputSchema.parse(request.body);

      const target = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      if (!target) {
        return reply.code(404).send({ error: 'User not found' });
      }

      const willRemainAdmin = (input.role ?? target.role) === 'admin';
      const willRemainActive = (input.isActive ?? (target.is_active === 1)) === true;

      if (target.role === 'admin' && target.is_active === 1 && (!willRemainAdmin || !willRemainActive)) {
        const activeAdminsRow = await dbHandle.db
          .selectFrom('users')
          .select(({ fn }) => fn.countAll<number>().as('count'))
          .where('role', '=', 'admin')
          .where('is_active', '=', 1)
          .executeTakeFirst();

        if (Number(activeAdminsRow?.count ?? 0) <= 1) {
          return reply
            .code(400)
            .send({ error: 'Cannot demote or deactivate the last active admin' });
        }
      }

      const now = new Date().toISOString();
      const updates: {
        display_name?: string;
        role?: typeof target.role;
        is_active?: number;
        password_hash?: string;
        updated_at: string;
      } = { updated_at: now };

      if (input.displayName !== undefined) updates.display_name = input.displayName;
      if (input.role !== undefined) updates.role = input.role;
      if (input.isActive !== undefined) updates.is_active = input.isActive ? 1 : 0;
      if (input.password !== undefined) {
        updates.password_hash = await hashPassword(input.password);
      }

      await dbHandle.db.updateTable('users').set(updates).where('id', '=', id).execute();

      if (input.isActive === false || input.password !== undefined) {
        await dbHandle.db.deleteFrom('sessions').where('user_id', '=', id).execute();
      }

      const updated = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirstOrThrow();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.updated',
        entityType: 'user',
        entityId: id,
        metadata: {
          role: updated.role,
          isActive: updated.is_active === 1,
          passwordChanged: input.password !== undefined,
        },
      });

      return reply.send({ user: toPublicUser(updated) });
    },
  );

  app.get<{ Querystring: { limit?: string } }>(
    '/api/v1/audit',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const rawLimit = Number(request.query.limit ?? 50);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
        : 50;

      const rows = await dbHandle.db
        .selectFrom('audit_events')
        .selectAll()
        .orderBy('created_at', 'desc')
        .limit(limit)
        .execute();

      const events: AuditEvent[] = rows.map((row) => {
        let metadata: Record<string, unknown> | null = null;
        if (row.metadata_json) {
          try {
            metadata = JSON.parse(row.metadata_json) as Record<string, unknown>;
          } catch {
            metadata = null;
          }
        }
        return {
          id: row.id,
          actorUserId: row.actor_user_id,
          action: row.action,
          entityType: row.entity_type,
          entityId: row.entity_id,
          metadata,
          createdAt: row.created_at,
        };
      });

      return reply.send({ events });
    },
  );
}
