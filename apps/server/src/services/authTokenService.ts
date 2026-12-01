import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { Kysely } from 'kysely';
import type { AuthTokenPurpose } from '@testfed/shared';
import { hashPassword, hashSessionToken } from '../auth/password.js';
import type { AppConfig } from '../config.js';
import type { Database, UsersTable } from '../db/types.js';
import { ServiceHttpError } from './repositoryService.js';

export function resolvePublicBaseUrl(config: AppConfig, request: FastifyRequest): string {
  const configured = config.APP_BASE_URL.trim().replace(/\/+$/, '');
  if (configured) {
    return configured;
  }
  const host = request.headers.host || `127.0.0.1:${config.PORT}`;
  return `${request.protocol}://${host}`;
}

export async function createAuthToken(
  db: Kysely<Database>,
  params: {
    userId: string;
    purpose: AuthTokenPurpose;
    ttlMs: number;
    createdBy: string | null;
  },
): Promise<{ rawToken: string; expiresAt: string }> {
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAt = new Date(now.getTime() + params.ttlMs).toISOString();
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);

  // Invalidate any previous unused tokens for the same user + purpose
  await db
    .updateTable('auth_tokens')
    .set({ used_at: nowIso })
    .where('user_id', '=', params.userId)
    .where('purpose', '=', params.purpose)
    .where('used_at', 'is', null)
    .execute();

  await db
    .insertInto('auth_tokens')
    .values({
      id: crypto.randomUUID(),
      user_id: params.userId,
      token_hash: tokenHash,
      purpose: params.purpose,
      expires_at: expiresAt,
      used_at: null,
      created_by: params.createdBy,
      created_at: nowIso,
    })
    .execute();

  return { rawToken, expiresAt };
}

export async function inspectAuthToken(
  db: Kysely<Database>,
  rawToken: string,
  purpose: AuthTokenPurpose,
): Promise<{ valid: boolean; email?: string; displayName?: string }> {
  if (!rawToken || rawToken.length < 16) {
    return { valid: false };
  }
  const tokenHash = hashSessionToken(rawToken);
  const nowIso = new Date().toISOString();

  const row = await db
    .selectFrom('auth_tokens')
    .innerJoin('users', 'users.id', 'auth_tokens.user_id')
    .select([
      'auth_tokens.expires_at as expires_at',
      'auth_tokens.used_at as used_at',
      'users.email as email',
      'users.display_name as display_name',
      'users.is_active as is_active',
    ])
    .where('auth_tokens.token_hash', '=', tokenHash)
    .where('auth_tokens.purpose', '=', purpose)
    .executeTakeFirst();

  if (!row || row.used_at !== null || row.expires_at <= nowIso) {
    return { valid: false };
  }
  if (purpose === 'password_reset' && row.is_active !== 1) {
    return { valid: false };
  }

  return {
    valid: true,
    email: row.email,
    displayName: row.display_name,
  };
}

export async function consumeAuthTokenAndSetPassword(
  db: Kysely<Database>,
  params: {
    rawToken: string;
    purpose: AuthTokenPurpose;
    newPassword: string;
  },
): Promise<UsersTable> {
  const tokenHash = hashSessionToken(params.rawToken);
  const nowIso = new Date().toISOString();

  const tokenRow = await db
    .selectFrom('auth_tokens')
    .selectAll()
    .where('token_hash', '=', tokenHash)
    .where('purpose', '=', params.purpose)
    .executeTakeFirst();

  if (!tokenRow || tokenRow.used_at !== null || tokenRow.expires_at <= nowIso) {
    throw new ServiceHttpError(400, 'Invalid or expired token');
  }

  const userRow = await db
    .selectFrom('users')
    .selectAll()
    .where('id', '=', tokenRow.user_id)
    .executeTakeFirst();

  if (!userRow) {
    throw new ServiceHttpError(404, 'User not found');
  }

  if (params.purpose === 'password_reset' && userRow.is_active !== 1) {
    throw new ServiceHttpError(403, 'User account is disabled');
  }

  const passwordHash = await hashPassword(params.newPassword);

  await db.transaction().execute(async (trx) => {
    const claimed = await trx
      .updateTable('auth_tokens')
      .set({ used_at: nowIso })
      .where('id', '=', tokenRow.id)
      .where('used_at', 'is', null)
      .executeTakeFirst();

    if (Number(claimed.numUpdatedRows ?? 0) === 0) {
      throw new ServiceHttpError(400, 'Token has already been used');
    }

    await trx
      .updateTable('users')
      .set({
        password_hash: passwordHash,
        is_active: 1,
        updated_at: nowIso,
      })
      .where('id', '=', userRow.id)
      .execute();

    // Revoke all existing sessions on activation or password reset
    await trx.deleteFrom('sessions').where('user_id', '=', userRow.id).execute();
  });

  return db
    .selectFrom('users')
    .selectAll()
    .where('id', '=', userRow.id)
    .executeTakeFirstOrThrow();
}
