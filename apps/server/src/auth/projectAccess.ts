import type { Kysely } from 'kysely';
import {
  hasPermission,
  type Permission,
  type PublicUser,
  type UserRole,
} from '@testfed/shared';
import type { Database } from '../db/types.js';
import { ServiceHttpError } from '../services/repositoryService.js';
import {
  computeEffectivePermissions,
  getPermissionsForRole,
  getUserPermissionOverridesMap,
} from './rbac.js';

export interface ProjectAccessOptions {
  strictMembership?: boolean;
}

function isStrictMembership(opts?: ProjectAccessOptions): boolean {
  return opts?.strictMembership ?? process.env.STRICT_PROJECT_MEMBERSHIP === 'true';
}

export async function getViewerProjectIds(
  db: Kysely<Database>,
  userId: string,
): Promise<string[]> {
  const rows = await db
    .selectFrom('project_members')
    .select('project_id')
    .where('user_id', '=', userId)
    .execute();
  return rows.map((r) => r.project_id);
}

/**
 * Returns restricted list of project IDs accessible to `user`, or `null` when unrestricted.
 * - `admin`: always unrestricted (`null`).
 * - `viewer`: strict whitelist from `project_members` (empty array = zero projects).
 * - `lead` / `tester`: if assigned to at least one project in `project_members`, restricted
 *   to those projects; if unassigned, returns `[]` when `STRICT_PROJECT_MEMBERSHIP=true`,
 *   otherwise `null` (default workspace-wide access).
 */
export async function getAccessibleProjectIds(
  db: Kysely<Database>,
  user: PublicUser | null,
  opts?: ProjectAccessOptions,
): Promise<string[] | null> {
  if (!user) {
    throw new ServiceHttpError(401, 'Authentication required');
  }
  if (user.role === 'admin') {
    return null;
  }
  const memberIds = await getViewerProjectIds(db, user.id);
  if (user.role === 'viewer') {
    return memberIds;
  }
  if (memberIds.length > 0) {
    return memberIds;
  }
  return isStrictMembership(opts) ? [] : null;
}

export async function assertProjectAccess(
  db: Kysely<Database>,
  user: PublicUser | null,
  projectId: string,
  opts?: ProjectAccessOptions,
): Promise<void> {
  const allowedIds = await getAccessibleProjectIds(db, user, opts);
  if (allowedIds !== null && !allowedIds.includes(projectId)) {
    throw new ServiceHttpError(403, 'You do not have access to this project');
  }
}

/**
 * Resolves the effective role of `user` inside `projectId`:
 * - `admin` is always `'admin'`.
 * - If a `project_members` row exists for `(projectId, user.id)`, its per-project `role` applies.
 * - Otherwise verifies project access and falls back to `user.role`.
 */
export async function getEffectiveProjectRole(
  db: Kysely<Database>,
  user: PublicUser | null,
  projectId: string,
  opts?: ProjectAccessOptions,
): Promise<UserRole> {
  if (!user) {
    throw new ServiceHttpError(401, 'Authentication required');
  }
  if (user.role === 'admin') {
    return 'admin';
  }
  const row = await db
    .selectFrom('project_members')
    .select('role')
    .where('project_id', '=', projectId)
    .where('user_id', '=', user.id)
    .executeTakeFirst();

  if (row) {
    return row.role;
  }

  await assertProjectAccess(db, user, projectId, opts);
  return user.role;
}

export async function assertProjectPermission(
  db: Kysely<Database>,
  user: PublicUser | null,
  projectId: string,
  permission: Permission,
  opts?: ProjectAccessOptions,
): Promise<void> {
  if (!user) {
    throw new ServiceHttpError(401, 'Authentication required');
  }
  if (user.role === 'admin') {
    return;
  }

  const row = await db
    .selectFrom('project_members')
    .select('role')
    .where('project_id', '=', projectId)
    .where('user_id', '=', user.id)
    .executeTakeFirst();

  if (!row) {
    await assertProjectAccess(db, user, projectId, opts);
    const allowed = user.permissions
      ? user.permissions.includes(permission)
      : hasPermission(user.role, permission);
    if (!allowed) {
      throw new ServiceHttpError(403, 'Insufficient permissions for this project');
    }
    return;
  }

  const rolePerms = await getPermissionsForRole(db, row.role);
  const overridesMap = await getUserPermissionOverridesMap(db, [user.id]);
  const rawOverrides = overridesMap.get(user.id);
  const effectiveOverrides =
    row.role === 'viewer' && rawOverrides
      ? { allow: [], deny: rawOverrides.deny }
      : rawOverrides;
  const effectivePerms = computeEffectivePermissions(row.role, rolePerms, effectiveOverrides);
  if (!effectivePerms.includes(permission)) {
    throw new ServiceHttpError(403, 'Insufficient permissions for this project');
  }
}
