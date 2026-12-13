import type { Kysely } from 'kysely';
import {
  ALL_PERMISSIONS,
  getDefaultPermissionsForRole,
  type Permission,
  type PublicUser,
  type UserPermissionOverrides,
  type UserRole,
} from '@testfed/shared';
import type { Database, UsersTable } from '../db/types.js';

const ROLES: readonly UserRole[] = ['admin', 'lead', 'tester', 'viewer'];
const VALID_PERMISSIONS = new Set<string>(ALL_PERMISSIONS);

function isPermission(val: string): val is Permission {
  return VALID_PERMISSIONS.has(val);
}

export async function getRolePermissionsMap(
  db: Kysely<Database>,
): Promise<Record<UserRole, Permission[]>> {
  const rows = await db
    .selectFrom('role_permissions')
    .select(['role', 'permission', 'granted'])
    .execute();

  const overrides = new Map<UserRole, Map<Permission, boolean>>();
  for (const row of rows) {
    if (!isPermission(row.permission)) continue;
    let roleMap = overrides.get(row.role);
    if (!roleMap) {
      roleMap = new Map();
      overrides.set(row.role, roleMap);
    }
    roleMap.set(row.permission, row.granted === 1);
  }

  const result = {} as Record<UserRole, Permission[]>;
  for (const role of ROLES) {
    if (role === 'admin') {
      result.admin = [...ALL_PERMISSIONS];
      continue;
    }
    const defaults = new Set(getDefaultPermissionsForRole(role));
    const roleMap = overrides.get(role);
    if (!roleMap) {
      result[role] = [...defaults];
      continue;
    }
    result[role] = ALL_PERMISSIONS.filter((p) =>
      roleMap.has(p) ? roleMap.get(p)! : defaults.has(p),
    );
  }
  return result;
}

export async function getPermissionsForRole(
  db: Kysely<Database>,
  role: UserRole,
): Promise<Permission[]> {
  if (role === 'admin') return [...ALL_PERMISSIONS];
  const map = await getRolePermissionsMap(db);
  return map[role];
}

export async function getUserPermissionOverridesMap(
  db: Kysely<Database>,
  userIds: string[],
): Promise<Map<string, UserPermissionOverrides>> {
  const map = new Map<string, UserPermissionOverrides>();
  if (userIds.length === 0) return map;

  const rows = await db
    .selectFrom('user_permission_overrides')
    .select(['user_id', 'permission', 'effect'])
    .where('user_id', 'in', userIds)
    .execute();

  for (const row of rows) {
    if (!isPermission(row.permission)) continue;
    let entry = map.get(row.user_id);
    if (!entry) {
      entry = { allow: [], deny: [] };
      map.set(row.user_id, entry);
    }
    if (row.effect === 'allow') {
      entry.allow.push(row.permission);
    } else if (row.effect === 'deny') {
      entry.deny.push(row.permission);
    }
  }
  return map;
}

export function computeEffectivePermissions(
  role: UserRole,
  rolePermissions: readonly Permission[],
  overrides?: UserPermissionOverrides,
): Permission[] {
  if (role === 'admin') return [...ALL_PERMISSIONS];
  const set = new Set<Permission>(rolePermissions);
  if (overrides) {
    for (const p of overrides.allow) set.add(p);
    for (const p of overrides.deny) set.delete(p);
  }
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

export async function setRolePermissions(
  db: Kysely<Database>,
  role: UserRole,
  permissions: readonly Permission[],
): Promise<Permission[]> {
  if (role === 'admin') {
    return [...ALL_PERMISSIONS];
  }
  const grantedSet = new Set<Permission>(permissions);
  const now = new Date().toISOString();

  await db.transaction().execute(async (trx) => {
    await trx.deleteFrom('role_permissions').where('role', '=', role).execute();
    await trx
      .insertInto('role_permissions')
      .values(
        ALL_PERMISSIONS.map((p) => ({
          role,
          permission: p,
          granted: grantedSet.has(p) ? 1 : 0,
          updated_at: now,
        })),
      )
      .execute();
  });

  return ALL_PERMISSIONS.filter((p) => grantedSet.has(p));
}

export async function setUserPermissionOverrides(
  db: Kysely<Database>,
  userId: string,
  allow: readonly Permission[],
  deny: readonly Permission[],
): Promise<UserPermissionOverrides> {
  const denySet = new Set<Permission>(deny);
  const allowSet = new Set<Permission>(allow.filter((p) => !denySet.has(p)));
  const now = new Date().toISOString();

  const rows: {
    user_id: string;
    permission: Permission;
    effect: 'allow' | 'deny';
    updated_at: string;
  }[] = [];

  for (const p of allowSet) {
    rows.push({ user_id: userId, permission: p, effect: 'allow', updated_at: now });
  }
  for (const p of denySet) {
    rows.push({ user_id: userId, permission: p, effect: 'deny', updated_at: now });
  }

  await db.transaction().execute(async (trx) => {
    await trx
      .deleteFrom('user_permission_overrides')
      .where('user_id', '=', userId)
      .execute();
    if (rows.length > 0) {
      await trx.insertInto('user_permission_overrides').values(rows).execute();
    }
  });

  return {
    allow: ALL_PERMISSIONS.filter((p) => allowSet.has(p)),
    deny: ALL_PERMISSIONS.filter((p) => denySet.has(p)),
  };
}

export async function enrichPublicUsers(
  db: Kysely<Database>,
  rows: UsersTable[],
): Promise<PublicUser[]> {
  if (rows.length === 0) return [];
  const [roleMap, overridesMap] = await Promise.all([
    getRolePermissionsMap(db),
    getUserPermissionOverridesMap(
      db,
      rows.map((r) => r.id),
    ),
  ]);

  return rows.map((row) => {
    const overrides = overridesMap.get(row.id) ?? { allow: [], deny: [] };
    const permissions = computeEffectivePermissions(row.role, roleMap[row.role], overrides);
    return {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
      permissions,
      permissionOverrides: overrides,
    };
  });
}

export async function enrichPublicUser(
  db: Kysely<Database>,
  row: UsersTable,
): Promise<PublicUser> {
  const [enriched] = await enrichPublicUsers(db, [row]);
  return enriched!;
}
