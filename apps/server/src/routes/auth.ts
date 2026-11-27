import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  LoginInputSchema,
  SetupAdminInputSchema,
  type AuthMeResponse,
} from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { recordAuditEvent } from '../auth/audit.js';
import { hashPassword, generateSessionToken, hashSessionToken, verifyPassword } from '../auth/password.js';
import { SESSION_COOKIE_NAME, toPublicUser } from '../auth/plugin.js';

async function createSessionForUser(
  dbHandle: DbHandle,
  config: AppConfig,
  userId: string,
  reply: FastifyReply,
): Promise<void> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.SESSION_TTL_HOURS * 3600 * 1000);

  await dbHandle.db
    .insertInto('sessions')
    .values({
      id: crypto.randomUUID(),
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
    })
    .execute();

  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.COOKIE_SECURE,
    path: '/',
    maxAge: config.SESSION_TTL_HOURS * 3600,
  });
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
): Promise<void> {
  app.get('/api/v1/auth/me', async (request, reply): Promise<AuthMeResponse> => {
    let needsSetup = false;
    if (config.AUTH_MODE === 'multi-user') {
      const countRow = await dbHandle.db
        .selectFrom('users')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .executeTakeFirst();
      needsSetup = Number(countRow?.count ?? 0) === 0;
    }

    return reply.send({
      authMode: config.AUTH_MODE,
      needsSetup,
      user: request.currentUser,
    });
  });

  app.post(
    '/api/v1/auth/setup',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Setup is only available in multi-user mode' });
      }

      const input = SetupAdminInputSchema.parse(request.body);
      const countRow = await dbHandle.db
        .selectFrom('users')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .executeTakeFirst();

      if (Number(countRow?.count ?? 0) > 0) {
        return reply.code(409).send({ error: 'Initial admin is already configured' });
      }

      const now = new Date().toISOString();
      const userId = crypto.randomUUID();
      const userRow = {
        id: userId,
        email: input.email.toLowerCase(),
        password_hash: await hashPassword(input.password),
        display_name: input.displayName,
        role: 'admin' as const,
        auth_provider: 'local',
        external_subject: null,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('users').values(userRow).execute();
      await createSessionForUser(dbHandle, config, userId, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userId,
        action: 'auth.setup_admin',
        entityType: 'user',
        entityId: userId,
        metadata: { email: userRow.email },
      });

      return reply.code(201).send({ user: toPublicUser(userRow) });
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Login is only available in multi-user mode' });
      }

      const input = LoginInputSchema.parse(request.body);
      const email = input.email.toLowerCase();

      const userRow = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('email', '=', email)
        .executeTakeFirst();

      if (
        !userRow ||
        userRow.is_active !== 1 ||
        !userRow.password_hash ||
        !(await verifyPassword(input.password, userRow.password_hash))
      ) {
        return reply.code(401).send({ error: 'Invalid email or password' });
      }

      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.login',
        entityType: 'user',
        entityId: userRow.id,
      });

      return reply.code(200).send({ user: toPublicUser(userRow) });
    },
  );

  app.post('/api/v1/auth/logout', async (request, reply) => {
    if (request.sessionId) {
      await dbHandle.db.deleteFrom('sessions').where('id', '=', request.sessionId).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'auth.logout',
        entityType: 'session',
        entityId: request.sessionId,
      });
    }

    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.code(200).send({ ok: true });
  });
}
