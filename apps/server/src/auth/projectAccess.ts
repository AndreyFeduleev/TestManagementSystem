import type { Kysely } from 'kysely';
import type { PublicUser } from '@testfed/shared';
import type { Database } from '../db/types.js';
import { ServiceHttpError } from '../services/repositoryService.js';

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
 *   to those projects (department isolation); if unassigned, unrestricted (`null`).
 */
export async function getAccessibleProjectIds(
  db: Kysely<Database>,
  user: PublicUser | null,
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
  return memberIds.length > 0 ? memberIds : null;
}

export async function assertProjectAccess(
  db: Kysely<Database>,
  user: PublicUser | null,
  projectId: string,
): Promise<void> {
  const allowedIds = await getAccessibleProjectIds(db, user);
  if (allowedIds !== null && !allowedIds.includes(projectId)) {
    throw new ServiceHttpError(403, 'You do not have access to this project');
  }
}
