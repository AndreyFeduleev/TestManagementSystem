import crypto from 'node:crypto';
import { sql, type Kysely } from 'kysely';
import type {
  CreateRunReportShareInput,
  CreateTestItemCommentInput,
  GlobalSearchResponse,
  PublicUser,
  RunReportShareSummary,
  TestItemComment,
} from '@testfed/shared';
import { getViewerProjectIds } from '../auth/projectAccess.js';
import type { Database, RunReportSharesTable } from '../db/types.js';
import { ServiceHttpError } from './repositoryService.js';

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

export async function globalSearch(
  db: Kysely<Database>,
  user: PublicUser,
  rawQuery: string,
  limit = 8,
): Promise<GlobalSearchResponse> {
  const q = rawQuery.trim();
  const capped = Math.min(Math.max(limit, 1), 20);
  const viewerProjectIds =
    user.role === 'viewer' ? await getViewerProjectIds(db, user.id) : null;

  if (viewerProjectIds !== null && viewerProjectIds.length === 0) {
    return { query: q, projects: [], items: [], runs: [], plans: [] };
  }

  if (!q) {
    let projQ = db
      .selectFrom('projects')
      .select(['id', 'key', 'name'])
      .orderBy('updated_at', 'desc')
      .limit(5);
    let runsQ = db
      .selectFrom('test_runs')
      .innerJoin('projects', 'projects.id', 'test_runs.project_id')
      .select([
        'test_runs.id',
        'test_runs.project_id',
        'projects.key as project_key',
        'test_runs.title',
        'test_runs.status',
        'test_runs.environment',
      ])
      .orderBy('test_runs.created_at', 'desc')
      .limit(5);

    if (viewerProjectIds !== null) {
      projQ = projQ.where('id', 'in', viewerProjectIds);
      runsQ = runsQ.where('test_runs.project_id', 'in', viewerProjectIds);
    }

    const [projects, runs] = await Promise.all([projQ.execute(), runsQ.execute()]);
    return {
      query: '',
      projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name })),
      items: [],
      runs: runs.map((r) => ({
        id: r.id,
        projectId: r.project_id,
        projectKey: r.project_key,
        title: r.title,
        status: r.status,
        environment: r.environment,
      })),
      plans: [],
    };
  }

  const pattern = `%${escapeLike(q.toLowerCase())}%`;

  let projQ = db
    .selectFrom('projects')
    .select(['id', 'key', 'name'])
    .where((eb) =>
      eb.or([
        sql<boolean>`LOWER(projects.name) LIKE ${pattern} ESCAPE '\\'`,
        sql<boolean>`LOWER(projects.key) LIKE ${pattern} ESCAPE '\\'`,
      ]),
    )
    .orderBy('name', 'asc')
    .limit(5);

  let itemsQ = db
    .selectFrom('test_items')
    .innerJoin('projects', 'projects.id', 'test_items.project_id')
    .select([
      'test_items.id',
      'test_items.project_id',
      'projects.key as project_key',
      'test_items.code',
      'test_items.kind',
      'test_items.title',
      'test_items.priority',
    ])
    .where('test_items.deleted_at', 'is', null)
    .where((eb) =>
      eb.or([
        sql<boolean>`LOWER(test_items.code) LIKE ${pattern} ESCAPE '\\'`,
        sql<boolean>`LOWER(test_items.title) LIKE ${pattern} ESCAPE '\\'`,
      ]),
    )
    .orderBy('test_items.updated_at', 'desc')
    .limit(capped);

  let runsQ = db
    .selectFrom('test_runs')
    .innerJoin('projects', 'projects.id', 'test_runs.project_id')
    .select([
      'test_runs.id',
      'test_runs.project_id',
      'projects.key as project_key',
      'test_runs.title',
      'test_runs.status',
      'test_runs.environment',
    ])
    .where((eb) =>
      eb.or([
        sql<boolean>`LOWER(test_runs.title) LIKE ${pattern} ESCAPE '\\'`,
        sql<boolean>`LOWER(COALESCE(test_runs.environment, '')) LIKE ${pattern} ESCAPE '\\'`,
      ]),
    )
    .orderBy('test_runs.created_at', 'desc')
    .limit(capped);

  let plansQ = db
    .selectFrom('test_plans')
    .innerJoin('projects', 'projects.id', 'test_plans.project_id')
    .select([
      'test_plans.id',
      'test_plans.project_id',
      'projects.key as project_key',
      'test_plans.title',
      'test_plans.status',
    ])
    .where(sql<boolean>`LOWER(test_plans.title) LIKE ${pattern} ESCAPE '\\'`)
    .orderBy('test_plans.updated_at', 'desc')
    .limit(5);

  if (viewerProjectIds !== null) {
    projQ = projQ.where('projects.id', 'in', viewerProjectIds);
    itemsQ = itemsQ.where('test_items.project_id', 'in', viewerProjectIds);
    runsQ = runsQ.where('test_runs.project_id', 'in', viewerProjectIds);
    plansQ = plansQ.where('test_plans.project_id', 'in', viewerProjectIds);
  }

  const [projects, items, runs, plans] = await Promise.all([
    projQ.execute(),
    itemsQ.execute(),
    runsQ.execute(),
    plansQ.execute(),
  ]);

  return {
    query: q,
    projects: projects.map((p) => ({ id: p.id, key: p.key, name: p.name })),
    items: items.map((i) => ({
      id: i.id,
      projectId: i.project_id,
      projectKey: i.project_key,
      code: i.code,
      kind: i.kind,
      title: i.title,
      priority: i.priority,
    })),
    runs: runs.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      projectKey: r.project_key,
      title: r.title,
      status: r.status,
      environment: r.environment,
    })),
    plans: plans.map((p) => ({
      id: p.id,
      projectId: p.project_id,
      projectKey: p.project_key,
      title: p.title,
      status: p.status,
    })),
  };
}

export async function listTestItemComments(
  db: Kysely<Database>,
  itemId: string,
): Promise<TestItemComment[]> {
  const rows = await db
    .selectFrom('test_item_comments')
    .leftJoin('users', 'users.id', 'test_item_comments.author_id')
    .select([
      'test_item_comments.id',
      'test_item_comments.test_item_id',
      'test_item_comments.author_id',
      'test_item_comments.body',
      'test_item_comments.created_at',
      'test_item_comments.updated_at',
      'users.display_name as author_name',
      'users.email as author_email',
    ])
    .where('test_item_comments.test_item_id', '=', itemId)
    .orderBy('test_item_comments.created_at', 'asc')
    .execute();

  return rows.map((r) => ({
    id: r.id,
    testItemId: r.test_item_id,
    authorId: r.author_id,
    authorName: r.author_name ?? 'Deleted User',
    authorEmail: r.author_email ?? null,
    body: r.body,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createTestItemComment(
  db: Kysely<Database>,
  itemId: string,
  author: PublicUser,
  input: CreateTestItemCommentInput,
): Promise<TestItemComment> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db
    .insertInto('test_item_comments')
    .values({
      id,
      test_item_id: itemId,
      author_id: author.id,
      body: input.body,
      created_at: now,
      updated_at: now,
    })
    .execute();

  return {
    id,
    testItemId: itemId,
    authorId: author.id,
    authorName: author.displayName,
    authorEmail: author.email,
    body: input.body,
    createdAt: now,
    updatedAt: now,
  };
}

export async function deleteTestItemComment(
  db: Kysely<Database>,
  commentId: string,
  user: PublicUser,
): Promise<{ projectId: string; testItemId: string }> {
  const row = await db
    .selectFrom('test_item_comments')
    .innerJoin('test_items', 'test_items.id', 'test_item_comments.test_item_id')
    .select([
      'test_item_comments.id',
      'test_item_comments.author_id',
      'test_item_comments.test_item_id',
      'test_items.project_id',
    ])
    .where('test_item_comments.id', '=', commentId)
    .executeTakeFirst();

  if (!row) {
    throw new ServiceHttpError(404, 'Comment not found');
  }

  const canDelete =
    row.author_id === user.id || user.role === 'admin' || user.role === 'lead';
  if (!canDelete) {
    throw new ServiceHttpError(403, 'You can only delete your own comments');
  }

  await db.deleteFrom('test_item_comments').where('id', '=', commentId).execute();
  return { projectId: row.project_id, testItemId: row.test_item_id };
}

function serializeShare(row: RunReportSharesTable): RunReportShareSummary {
  return {
    id: row.id,
    runId: row.run_id,
    token: row.token,
    sharePath: `/r/${row.token}`,
    label: row.label,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export async function listRunReportShares(
  db: Kysely<Database>,
  runId: string,
): Promise<RunReportShareSummary[]> {
  const rows = await db
    .selectFrom('run_report_shares')
    .selectAll()
    .where('run_id', '=', runId)
    .where('revoked_at', 'is', null)
    .orderBy('created_at', 'desc')
    .execute();

  return rows.map(serializeShare);
}

export async function createRunReportShare(
  db: Kysely<Database>,
  runId: string,
  userId: string | null,
  input: CreateRunReportShareInput,
): Promise<RunReportShareSummary> {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('base64url');
  const now = new Date();
  const expiresAt = input.expiresInDays
    ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const row: RunReportSharesTable = {
    id,
    run_id: runId,
    token,
    label: input.label?.trim() || null,
    expires_at: expiresAt,
    revoked_at: null,
    created_by: userId,
    created_at: now.toISOString(),
  };

  await db.insertInto('run_report_shares').values(row).execute();
  return serializeShare(row);
}

export async function revokeRunReportShare(
  db: Kysely<Database>,
  runId: string,
  shareId: string,
): Promise<void> {
  const existing = await db
    .selectFrom('run_report_shares')
    .select('id')
    .where('id', '=', shareId)
    .where('run_id', '=', runId)
    .executeTakeFirst();

  if (!existing) {
    throw new ServiceHttpError(404, 'Share link not found');
  }

  await db
    .updateTable('run_report_shares')
    .set({ revoked_at: new Date().toISOString() })
    .where('id', '=', shareId)
    .execute();
}

export async function resolveActiveReportShare(
  db: Kysely<Database>,
  token: string,
): Promise<RunReportSharesTable | null> {
  const row = await db
    .selectFrom('run_report_shares')
    .selectAll()
    .where('token', '=', token)
    .where('revoked_at', 'is', null)
    .executeTakeFirst();

  if (!row) return null;
  if (row.expires_at && row.expires_at <= new Date().toISOString()) {
    return null;
  }
  return row;
}
