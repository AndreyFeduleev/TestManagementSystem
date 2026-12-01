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

export async function assertProjectAccess(
  db: Kysely<Database>,
  user: PublicUser | null,
  projectId: string,
): Promise<void> {
  if (!user) {
    throw new ServiceHttpError(401, 'Authentication required');
  }
  if (user.role !== 'viewer') {
    return;
  }

  const membership = await db
    .selectFrom('project_members')
    .select('project_id')
    .where('project_id', '=', projectId)
    .where('user_id', '=', user.id)
    .executeTakeFirst();

  if (!membership) {
    throw new ServiceHttpError(403, 'You do not have access to this project');
  }
}
