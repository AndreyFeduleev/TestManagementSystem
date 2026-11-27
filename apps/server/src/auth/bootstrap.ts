import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import type { AppConfig } from '../config.js';
import type { Database, UsersTable } from '../db/types.js';
import { hashPassword } from './password.js';

export const LOCAL_ADMIN_EMAIL = 'local@testfed.local';

export async function ensureBootstrapUser(
  db: Kysely<Database>,
  config: AppConfig,
): Promise<UsersTable | null> {
  if (config.AUTH_MODE === 'single-user') {
    const existing = await db
      .selectFrom('users')
      .selectAll()
      .where('email', '=', LOCAL_ADMIN_EMAIL)
      .executeTakeFirst();

    if (existing) {
      return existing;
    }

    const now = new Date().toISOString();
    const localAdmin: UsersTable = {
      id: crypto.randomUUID(),
      email: LOCAL_ADMIN_EMAIL,
      password_hash: null,
      display_name: 'Local Admin',
      role: 'admin',
      auth_provider: 'local',
      external_subject: null,
      is_active: 1,
      created_at: now,
      updated_at: now,
    };

    await db.insertInto('users').values(localAdmin).execute();
    return localAdmin;
  }

  // multi-user headless bootstrap if env credentials are provided and DB has no users
  const countRow = await db
    .selectFrom('users')
    .select(({ fn }) => fn.countAll<number>().as('count'))
    .executeTakeFirst();

  const totalUsers = Number(countRow?.count ?? 0);
  const email = config.ADMIN_EMAIL.trim().toLowerCase();
  const password = config.ADMIN_PASSWORD;

  if (totalUsers === 0 && email && password) {
    const now = new Date().toISOString();
    const adminUser: UsersTable = {
      id: crypto.randomUUID(),
      email,
      password_hash: await hashPassword(password),
      display_name: config.ADMIN_NAME.trim() || 'Admin',
      role: 'admin',
      auth_provider: 'local',
      external_subject: null,
      is_active: 1,
      created_at: now,
      updated_at: now,
    };
    await db.insertInto('users').values(adminUser).execute();
    return adminUser;
  }

  return null;
}
