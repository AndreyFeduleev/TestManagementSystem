import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasPermission, type Permission, type PublicUser } from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import type { UsersTable } from '../db/types.js';
import { LOCAL_ADMIN_EMAIL } from './bootstrap.js';
import { hashSessionToken } from './password.js';
import { enrichPublicUser } from './rbac.js';

export const SESSION_COOKIE_NAME = 'testfed_session';

declare module 'fastify' {
  interface FastifyRequest {
    currentUser: PublicUser | null;
    sessionId: string | null;
  }
}

export function toPublicUser(row: UsersTable): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
}

export async function requireAuth(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!request.currentUser) {
    return reply.code(401).send({ error: 'Authentication required' });
  }
}

export function userHasPermission(user: PublicUser, permission: Permission): boolean {
  if (user.role === 'admin') return true;
  if (user.permissions) return user.permissions.includes(permission);
  return hasPermission(user.role, permission);
}

export function requirePermission(permission: Permission) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!request.currentUser) {
      return reply.code(401).send({ error: 'Authentication required' });
    }
    if (!userHasPermission(request.currentUser, permission)) {
      return reply.code(403).send({ error: 'Forbidden' });
    }
  };
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function registerAuthPlugin(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
): Promise<void> {
  await app.register(cookie);
  if (config.RATE_LIMIT_MAX > 0) {
    await app.register(rateLimit, {
      global: true,
      max: config.RATE_LIMIT_MAX,
      timeWindow: '1 minute',
      allowList: (req) => req.url === '/api/v1/health' || !req.url.startsWith('/api/'),
    });
  } else {
    await app.register(rateLimit, { global: false });
  }

  app.decorateRequest('currentUser', null);
  app.decorateRequest('sessionId', null);

  app.addHook('onRequest', async (request) => {
    request.currentUser = null;
    request.sessionId = null;

    if (config.AUTH_MODE === 'single-user') {
      const localUser = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('email', '=', LOCAL_ADMIN_EMAIL)
        .where('is_active', '=', 1)
        .executeTakeFirst();

      if (localUser) {
        request.currentUser = await enrichPublicUser(dbHandle.db, localUser);
      }
      return;
    }

    const token = request.cookies[SESSION_COOKIE_NAME];
    if (!token) {
      return;
    }

    const tokenHash = hashSessionToken(token);
    const sessionRow = await dbHandle.db
      .selectFrom('sessions')
      .select(['id', 'user_id', 'expires_at'])
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();

    if (!sessionRow) {
      return;
    }

    const nowIso = new Date().toISOString();
    if (sessionRow.expires_at <= nowIso) {
      await dbHandle.db.deleteFrom('sessions').where('id', '=', sessionRow.id).execute();
      return;
    }

    const userRow = await dbHandle.db
      .selectFrom('users')
      .selectAll()
      .where('id', '=', sessionRow.user_id)
      .where('is_active', '=', 1)
      .executeTakeFirst();

    if (!userRow) {
      return;
    }

    request.currentUser = await enrichPublicUser(dbHandle.db, userRow);
    request.sessionId = sessionRow.id;
  });

  app.addHook('preHandler', async (request, reply) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }
    const origin = request.headers.origin;
    if (!origin) {
      return;
    }
    const host = request.headers.host;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!host || originHost !== host.toLowerCase()) {
        return reply.code(403).send({ error: 'CSRF origin mismatch' });
      }
    } catch {
      return reply.code(403).send({ error: 'CSRF origin mismatch' });
    }
  });
}
