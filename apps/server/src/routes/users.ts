import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  ALL_PERMISSIONS,
  CreateUserInputSchema,
  InviteUserInputSchema,
  UpdateRolePermissionsInputSchema,
  UpdateUserInputSchema,
  UpdateUserPermissionsInputSchema,
  UserRoleSchema,
  type AuditEvent,
} from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { recordAuditEvent } from '../auth/audit.js';
import { hashPassword } from '../auth/password.js';
import { requirePermission, toPublicUser, userHasPermission } from '../auth/plugin.js';
import {
  enrichPublicUser,
  enrichPublicUsers,
  getRolePermissionsMap,
  setRolePermissions,
  setUserPermissionOverrides,
} from '../auth/rbac.js';
import { createAuthToken, resolvePublicBaseUrl } from '../services/authTokenService.js';
import {
  buildInviteEmail,
  buildPasswordResetEmail,
  createMailSender,
  type MailSender,
} from '../services/mailService.js';

export async function registerUserRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
  config: AppConfig,
  mailSender: MailSender = createMailSender(config),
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

      return reply.send({
        users: await enrichPublicUsers(dbHandle.db, rows),
        smtpConfigured: mailSender.isConfigured,
      });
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

      return reply.code(201).send({ user: await enrichPublicUser(dbHandle.db, userRow) });
    },
  );

  app.post(
    '/api/v1/users/invite',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'User invites are only available in multi-user mode' });
      }

      const input = InviteUserInputSchema.parse(request.body);
      const actor = request.currentUser;
      const canManageUsers = actor ? userHasPermission(actor, 'users.manage') : false;
      if (!canManageUsers && !(actor?.role === 'lead' && input.role === 'viewer')) {
        return reply.code(403).send({ error: 'Only admins can invite non-viewer users' });
      }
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
        password_hash: null,
        display_name: input.displayName,
        role: input.role,
        auth_provider: 'local',
        external_subject: null,
        is_active: 0,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('users').values(userRow).execute();

      const { rawToken, expiresAt } = await createAuthToken(dbHandle.db, {
        userId,
        purpose: 'invite',
        ttlMs: config.INVITE_TTL_HOURS * 3600 * 1000,
        createdBy: request.currentUser?.id ?? null,
      });

      const baseUrl = resolvePublicBaseUrl(config, request);
      const inviteUrl = `${baseUrl}/activate?token=${encodeURIComponent(rawToken)}`;

      let emailSent = false;
      let emailError: string | undefined;
      if (mailSender.isConfigured) {
        const mail = buildInviteEmail({
          displayName: input.displayName,
          inviteUrl,
          ttlHours: config.INVITE_TTL_HOURS,
        });
        const delivery = await mailSender.sendMail({ to: email, ...mail });
        emailSent = delivery.sent;
        emailError = delivery.error;
      }

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.invited',
        entityType: 'user',
        entityId: userId,
        metadata: { email, role: input.role, emailSent },
      });

      return reply.code(201).send({
        user: toPublicUser(userRow),
        inviteUrl,
        expiresAt,
        emailSent,
        emailError,
      });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/users/:id/resend-invite',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'User invites are only available in multi-user mode' });
      }

      const target = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', request.params.id)
        .executeTakeFirst();

      if (!target) {
        return reply.code(404).send({ error: 'User not found' });
      }
      if (target.is_active === 1 || target.password_hash !== null) {
        return reply.code(400).send({ error: 'User account is already activated' });
      }

      const { rawToken, expiresAt } = await createAuthToken(dbHandle.db, {
        userId: target.id,
        purpose: 'invite',
        ttlMs: config.INVITE_TTL_HOURS * 3600 * 1000,
        createdBy: request.currentUser?.id ?? null,
      });

      const baseUrl = resolvePublicBaseUrl(config, request);
      const inviteUrl = `${baseUrl}/activate?token=${encodeURIComponent(rawToken)}`;

      let emailSent = false;
      let emailError: string | undefined;
      if (mailSender.isConfigured) {
        const mail = buildInviteEmail({
          displayName: target.display_name,
          inviteUrl,
          ttlHours: config.INVITE_TTL_HOURS,
        });
        const delivery = await mailSender.sendMail({ to: target.email, ...mail });
        emailSent = delivery.sent;
        emailError = delivery.error;
      }

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.invite_resent',
        entityType: 'user',
        entityId: target.id,
        metadata: { email: target.email, emailSent },
      });

      return reply.send({ inviteUrl, expiresAt, emailSent, emailError });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/v1/users/:id/reset-link',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Password reset is only available in multi-user mode' });
      }

      const target = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', request.params.id)
        .executeTakeFirst();

      if (!target) {
        return reply.code(404).send({ error: 'User not found' });
      }
      if (target.is_active !== 1) {
        return reply.code(400).send({ error: 'User account is disabled' });
      }

      const { rawToken, expiresAt } = await createAuthToken(dbHandle.db, {
        userId: target.id,
        purpose: 'password_reset',
        ttlMs: config.RESET_TTL_MINUTES * 60 * 1000,
        createdBy: request.currentUser?.id ?? null,
      });

      const baseUrl = resolvePublicBaseUrl(config, request);
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;

      let emailSent = false;
      let emailError: string | undefined;
      if (mailSender.isConfigured) {
        const mail = buildPasswordResetEmail({
          displayName: target.display_name,
          resetUrl,
          ttlMinutes: config.RESET_TTL_MINUTES,
        });
        const delivery = await mailSender.sendMail({ to: target.email, ...mail });
        emailSent = delivery.sent;
        emailError = delivery.error;
      }

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.reset_link_created',
        entityType: 'user',
        entityId: target.id,
        metadata: { email: target.email, emailSent },
      });

      return reply.send({ resetUrl, expiresAt, emailSent, emailError });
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

      return reply.send({ user: await enrichPublicUser(dbHandle.db, updated) });
    },
  );

  app.get(
    '/api/v1/rbac/roles',
    { preHandler: requirePermission('users.manage') },
    async (_request, reply) => {
      const roles = await getRolePermissionsMap(dbHandle.db);
      return reply.send({
        roles,
        allPermissions: ALL_PERMISSIONS,
      });
    },
  );

  app.put<{ Params: { role: string } }>(
    '/api/v1/rbac/roles/:role/permissions',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const role = UserRoleSchema.parse(request.params.role);
      if (role === 'admin') {
        return reply.code(400).send({ error: 'Admin role always has all permissions' });
      }
      const input = UpdateRolePermissionsInputSchema.parse(request.body);
      const permissions = await setRolePermissions(dbHandle.db, role, input.permissions);
      const roles = await getRolePermissionsMap(dbHandle.db);

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'rbac.role_permissions_updated',
        entityType: 'role',
        entityId: role,
        metadata: { permissions },
      });

      return reply.send({ role, permissions, roles });
    },
  );

  app.put<{ Params: { id: string } }>(
    '/api/v1/users/:id/permissions',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const { id } = request.params;
      const input = UpdateUserPermissionsInputSchema.parse(request.body);

      const target = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();

      if (!target) {
        return reply.code(404).send({ error: 'User not found' });
      }
      if (target.role === 'admin') {
        return reply.code(400).send({ error: 'Admin role always has all permissions' });
      }

      const overrides = await setUserPermissionOverrides(
        dbHandle.db,
        id,
        input.allow,
        input.deny,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'user.permissions_updated',
        entityType: 'user',
        entityId: id,
        metadata: overrides,
      });

      return reply.send({ user: await enrichPublicUser(dbHandle.db, target) });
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
