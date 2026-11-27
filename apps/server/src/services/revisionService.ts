import crypto from 'node:crypto';
import type { Kysely, Transaction } from 'kysely';
import type {
  AutomationStatus,
  Priority,
  TestItemStatus,
} from '@testfed/shared';
import type { Database } from '../db/types.js';
import { ServiceHttpError, syncItemTags } from './repositoryService.js';

export type RevisionChangeType = 'created' | 'updated' | 'restored' | 'imported';

export interface TestItemRevisionSnapshot {
  suiteId: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
}

export async function recordTestItemRevision(
  dbOrTrx: Kysely<Database> | Transaction<Database>,
  itemId: string,
  actorUserId: string | null,
  changeType: RevisionChangeType,
): Promise<number> {
  const item = await dbOrTrx
    .selectFrom('test_items')
    .selectAll()
    .where('id', '=', itemId)
    .executeTakeFirst();

  if (!item) {
    throw new ServiceHttpError(404, 'Test item not found');
  }

  const [steps, checklistItems, tagRows, maxVerRow] = await Promise.all([
    dbOrTrx
      .selectFrom('test_steps')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('position', 'asc')
      .execute(),
    dbOrTrx
      .selectFrom('checklist_items')
      .selectAll()
      .where('test_item_id', '=', itemId)
      .orderBy('position', 'asc')
      .execute(),
    dbOrTrx
      .selectFrom('test_item_tags')
      .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
      .select('tags.name as name')
      .where('test_item_tags.test_item_id', '=', itemId)
      .orderBy('tags.name', 'asc')
      .execute(),
    dbOrTrx
      .selectFrom('test_item_revisions')
      .select(({ fn }) => fn.max<number>('version').as('maxVer'))
      .where('test_item_id', '=', itemId)
      .executeTakeFirst(),
  ]);

  const snapshot: TestItemRevisionSnapshot = {
    suiteId: item.suite_id,
    title: item.title,
    description: item.description,
    preconditions: item.preconditions,
    priority: item.priority,
    status: item.status,
    automationStatus: item.automation_status,
    tags: tagRows.map((t) => t.name),
    steps: steps.map((s) => ({
      action: s.action,
      expectedResult: s.expected_result,
    })),
    checklistItems: checklistItems.map((c) => ({
      section: c.section,
      title: c.title,
      expectedHint: c.expected_hint,
    })),
  };

  const nextVersion = Number(maxVerRow?.maxVer ?? 0) + 1;
  await dbOrTrx
    .insertInto('test_item_revisions')
    .values({
      id: crypto.randomUUID(),
      test_item_id: itemId,
      version: nextVersion,
      change_type: changeType,
      snapshot_json: JSON.stringify(snapshot),
      created_by: actorUserId,
      created_at: new Date().toISOString(),
    })
    .execute();

  return nextVersion;
}

export async function ensureInitialRevisionIfMissing(
  trx: Transaction<Database>,
  itemId: string,
  actorUserId: string | null,
): Promise<void> {
  const existing = await trx
    .selectFrom('test_item_revisions')
    .select('id')
    .where('test_item_id', '=', itemId)
    .limit(1)
    .executeTakeFirst();

  if (!existing) {
    await recordTestItemRevision(trx, itemId, actorUserId, 'created');
  }
}

export interface TestItemRevisionDto {
  id: string;
  testItemId: string;
  version: number;
  changeType: RevisionChangeType;
  snapshot: TestItemRevisionSnapshot;
  createdBy: string | null;
  authorName: string | null;
  createdAt: string;
}

export async function listTestItemRevisions(
  db: Kysely<Database>,
  itemId: string,
): Promise<TestItemRevisionDto[]> {
  const item = await db
    .selectFrom('test_items')
    .select('id')
    .where('id', '=', itemId)
    .executeTakeFirst();

  if (!item) {
    throw new ServiceHttpError(404, 'Test item not found');
  }

  const rows = await db
    .selectFrom('test_item_revisions')
    .leftJoin('users', 'users.id', 'test_item_revisions.created_by')
    .select([
      'test_item_revisions.id',
      'test_item_revisions.test_item_id',
      'test_item_revisions.version',
      'test_item_revisions.change_type',
      'test_item_revisions.snapshot_json',
      'test_item_revisions.created_by',
      'test_item_revisions.created_at',
      'users.display_name as author_name',
    ])
    .where('test_item_revisions.test_item_id', '=', itemId)
    .orderBy('test_item_revisions.version', 'desc')
    .execute();

  return rows.map((r) => ({
    id: r.id,
    testItemId: r.test_item_id,
    version: Number(r.version),
    changeType: r.change_type,
    snapshot: JSON.parse(r.snapshot_json) as TestItemRevisionSnapshot,
    createdBy: r.created_by,
    authorName: r.author_name ?? null,
    createdAt: r.created_at,
  }));
}

export async function restoreTestItemRevision(
  db: Kysely<Database>,
  itemId: string,
  revisionId: string,
  actorUserId: string | null,
): Promise<{ restoredFromVersion: number; newVersion: number }> {
  return db.transaction().execute(async (trx) => {
    const item = await trx
      .selectFrom('test_items')
      .selectAll()
      .where('id', '=', itemId)
      .executeTakeFirst();

    if (!item) {
      throw new ServiceHttpError(404, 'Test item not found');
    }
    if (item.deleted_at !== null) {
      throw new ServiceHttpError(400, 'Cannot restore revision of a deleted item; restore it from trash first');
    }

    const revision = await trx
      .selectFrom('test_item_revisions')
      .selectAll()
      .where('id', '=', revisionId)
      .where('test_item_id', '=', itemId)
      .executeTakeFirst();

    if (!revision) {
      throw new ServiceHttpError(404, 'Revision not found');
    }

    const snapshot = JSON.parse(revision.snapshot_json) as TestItemRevisionSnapshot;

    let resolvedSuiteId: string | null = snapshot.suiteId ?? null;
    if (resolvedSuiteId) {
      const suite = await trx
        .selectFrom('suites')
        .select('id')
        .where('id', '=', resolvedSuiteId)
        .where('project_id', '=', item.project_id)
        .executeTakeFirst();
      if (!suite) {
        resolvedSuiteId = null;
      }
    }

    await trx
      .updateTable('test_items')
      .set({
        suite_id: resolvedSuiteId,
        title: snapshot.title,
        description: snapshot.description,
        preconditions: snapshot.preconditions,
        priority: snapshot.priority,
        status: snapshot.status,
        automation_status: snapshot.automationStatus,
        updated_by: actorUserId,
        updated_at: new Date().toISOString(),
      })
      .where('id', '=', itemId)
      .execute();

    if (item.kind === 'case') {
      await trx.deleteFrom('test_steps').where('test_item_id', '=', itemId).execute();
      if (snapshot.steps.length > 0) {
        await trx
          .insertInto('test_steps')
          .values(
            snapshot.steps.map((s, idx) => ({
              id: crypto.randomUUID(),
              test_item_id: itemId,
              position: idx,
              action: s.action,
              expected_result: s.expectedResult,
            })),
          )
          .execute();
      }
    } else {
      await trx.deleteFrom('checklist_items').where('test_item_id', '=', itemId).execute();
      if (snapshot.checklistItems.length > 0) {
        await trx
          .insertInto('checklist_items')
          .values(
            snapshot.checklistItems.map((c, idx) => ({
              id: crypto.randomUUID(),
              test_item_id: itemId,
              section: c.section ?? null,
              position: idx,
              title: c.title,
              expected_hint: c.expectedHint ?? null,
            })),
          )
          .execute();
      }
    }

    await syncItemTags(trx, item.project_id, itemId, snapshot.tags ?? []);
    const newVersion = await recordTestItemRevision(trx, itemId, actorUserId, 'restored');

    return {
      restoredFromVersion: Number(revision.version),
      newVersion,
    };
  });
}
