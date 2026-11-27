import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import {
  computeChecklistStatus,
  type CreateRunInput,
  type Priority,
  type RunItemStatus,
  type SubItemResult,
  type TestItemKind,
  type UpdateRunItemInput,
} from '@testfed/shared';
import type {
  AttachmentsTable,
  ChecklistItemsTable,
  Database,
  IssueLinksTable,
  RunItemsTable,
  TestRunsTable,
  TestStepsTable,
} from '../db/types.js';
import { collectDescendantSuiteIds } from './csvService.js';
import { ServiceHttpError } from './repositoryService.js';

export interface RunItemSnapshot {
  code: string;
  kind: TestItemKind;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  tags: string[];
  steps: { id: string; position: number; action: string; expectedResult: string }[];
  checklistItems: {
    id: string;
    section: string | null;
    position: number;
    title: string;
    expectedHint: string | null;
  }[];
}

export interface RunStats {
  total: number;
  untested: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}

export function computeRunStats(statuses: RunItemStatus[]): RunStats {
  const stats: RunStats = {
    total: statuses.length,
    untested: 0,
    passed: 0,
    failed: 0,
    blocked: 0,
    skipped: 0,
  };
  for (const s of statuses) {
    stats[s]++;
  }
  return stats;
}

export function serializeRun(row: TestRunsTable, stats: RunStats) {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    description: row.description,
    environment: row.environment,
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    stats,
  };
}

export function serializeRunItem(
  row: RunItemsTable,
  issueLinks: IssueLinksTable[],
  attachments: AttachmentsTable[] = [],
) {
  let snapshot: RunItemSnapshot;
  try {
    snapshot = JSON.parse(row.snapshot_json) as RunItemSnapshot;
  } catch {
    snapshot = {
      code: 'UNKNOWN',
      kind: 'case',
      title: 'Corrupted snapshot',
      description: null,
      preconditions: null,
      priority: 'medium',
      tags: [],
      steps: [],
      checklistItems: [],
    };
  }

  let itemResults: SubItemResult[] = [];
  if (row.item_results_json) {
    try {
      itemResults = JSON.parse(row.item_results_json) as SubItemResult[];
    } catch {
      itemResults = [];
    }
  }

  return {
    id: row.id,
    runId: row.run_id,
    testItemId: row.test_item_id,
    snapshot,
    status: row.status,
    itemResults,
    actualResult: row.actual_result,
    comment: row.comment,
    executedBy: row.executed_by,
    executedAt: row.executed_at,
    issueLinks: issueLinks.map((l) => ({
      id: l.id,
      provider: l.provider,
      externalKey: l.external_key,
      externalUrl: l.external_url,
      cachedTitle: l.cached_title,
      cachedStatus: l.cached_status,
    })),
    attachments: attachments.map((a) => ({
      id: a.id,
      fileName: a.file_name,
      mimeType: a.mime_type,
      sizeBytes: a.size_bytes,
      createdAt: a.created_at,
      url: `/api/v1/attachments/${a.id}/content`,
    })),
  };
}

export async function getRunDetail(db: Kysely<Database>, runId: string) {
  const run = await db
    .selectFrom('test_runs')
    .selectAll()
    .where('id', '=', runId)
    .executeTakeFirst();

  if (!run) {
    return null;
  }

  const runItems = await db
    .selectFrom('run_items')
    .selectAll()
    .where('run_id', '=', runId)
    .execute();

  const runItemIds = runItems.map((r) => r.id);
  const [issueLinks, attachments] =
    runItemIds.length > 0
      ? await Promise.all([
          db
            .selectFrom('issue_links')
            .selectAll()
            .where('run_item_id', 'in', runItemIds)
            .orderBy('created_at', 'asc')
            .execute(),
          db
            .selectFrom('attachments')
            .selectAll()
            .where('run_item_id', 'in', runItemIds)
            .orderBy('created_at', 'asc')
            .execute(),
        ])
      : [[], []];

  const linksByRunItem = new Map<string, IssueLinksTable[]>();
  for (const l of issueLinks) {
    if (!l.run_item_id) continue;
    const list = linksByRunItem.get(l.run_item_id) ?? [];
    list.push(l);
    linksByRunItem.set(l.run_item_id, list);
  }

  const attachmentsByRunItem = new Map<string, AttachmentsTable[]>();
  for (const a of attachments) {
    if (!a.run_item_id) continue;
    const list = attachmentsByRunItem.get(a.run_item_id) ?? [];
    list.push(a);
    attachmentsByRunItem.set(a.run_item_id, list);
  }

  const stats = computeRunStats(runItems.map((r) => r.status));
  return {
    run: serializeRun(run, stats),
    items: runItems.map((r) =>
      serializeRunItem(
        r,
        linksByRunItem.get(r.id) ?? [],
        attachmentsByRunItem.get(r.id) ?? [],
      ),
    ),
  };
}

export async function createTestRun(
  db: Kysely<Database>,
  projectId: string,
  actorUserId: string | null,
  input: CreateRunInput,
) {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const hasExplicitSelection =
    (input.itemIds && input.itemIds.length > 0) ||
    (input.suiteIds && input.suiteIds.length > 0);

  let targetQuery = db
    .selectFrom('test_items')
    .selectAll()
    .where('project_id', '=', projectId)
    .where('deleted_at', 'is', null);

  if (hasExplicitSelection && !input.includeAllActive) {
    let expandedSuiteIds: string[] = [];
    if (input.suiteIds && input.suiteIds.length > 0) {
      const allSuites = await db
        .selectFrom('suites')
        .selectAll()
        .where('project_id', '=', projectId)
        .execute();

      const set = new Set<string>();
      for (const sid of input.suiteIds) {
        for (const desc of collectDescendantSuiteIds(allSuites, sid)) {
          set.add(desc);
        }
      }
      expandedSuiteIds = Array.from(set);
    }

    const itemIds = input.itemIds ?? [];
    targetQuery = targetQuery.where((eb) => {
      const conditions = [];
      if (itemIds.length > 0) conditions.push(eb('id', 'in', itemIds));
      if (expandedSuiteIds.length > 0) conditions.push(eb('suite_id', 'in', expandedSuiteIds));
      return eb.or(conditions);
    });
  }

  const selectedItems = await targetQuery
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .execute();

  if (selectedItems.length === 0) {
    throw new ServiceHttpError(400, 'No active test items selected for run');
  }

  const selectedIds = selectedItems.map((i) => i.id);
  const [steps, checklistItems, tagLinks] = await Promise.all([
    db
      .selectFrom('test_steps')
      .selectAll()
      .where('test_item_id', 'in', selectedIds)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('checklist_items')
      .selectAll()
      .where('test_item_id', 'in', selectedIds)
      .orderBy('position', 'asc')
      .execute(),
    db
      .selectFrom('test_item_tags')
      .innerJoin('tags', 'tags.id', 'test_item_tags.tag_id')
      .select(['test_item_tags.test_item_id as itemId', 'tags.name as name'])
      .where('test_item_tags.test_item_id', 'in', selectedIds)
      .orderBy('tags.name', 'asc')
      .execute(),
  ]);

  const stepsByItem = new Map<string, TestStepsTable[]>();
  for (const s of steps) {
    const list = stepsByItem.get(s.test_item_id) ?? [];
    list.push(s);
    stepsByItem.set(s.test_item_id, list);
  }

  const checklistByItem = new Map<string, ChecklistItemsTable[]>();
  for (const c of checklistItems) {
    const list = checklistByItem.get(c.test_item_id) ?? [];
    list.push(c);
    checklistByItem.set(c.test_item_id, list);
  }

  const tagsByItem = new Map<string, string[]>();
  for (const tl of tagLinks) {
    const list = tagsByItem.get(tl.itemId) ?? [];
    list.push(tl.name);
    tagsByItem.set(tl.itemId, list);
  }

  const runId = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('test_runs')
      .values({
        id: runId,
        project_id: projectId,
        title: input.title,
        description: input.description ?? null,
        environment: input.environment ?? null,
        status: 'open',
        created_by: actorUserId,
        created_at: now,
        closed_at: null,
      })
      .execute();

    await trx
      .insertInto('run_items')
      .values(
        selectedItems.map((item) => {
          const snapshot: RunItemSnapshot = {
            code: item.code,
            kind: item.kind,
            title: item.title,
            description: item.description,
            preconditions: item.preconditions,
            priority: item.priority,
            tags: tagsByItem.get(item.id) ?? [],
            steps: (stepsByItem.get(item.id) ?? []).map((s) => ({
              id: s.id,
              position: s.position,
              action: s.action,
              expectedResult: s.expected_result,
            })),
            checklistItems: (checklistByItem.get(item.id) ?? []).map((c) => ({
              id: c.id,
              section: c.section,
              position: c.position,
              title: c.title,
              expectedHint: c.expected_hint,
            })),
          };
          return {
            id: crypto.randomUUID(),
            run_id: runId,
            test_item_id: item.id,
            snapshot_json: JSON.stringify(snapshot),
            status: 'untested' as const,
            item_results_json: null,
            actual_result: null,
            comment: null,
            executed_by: null,
            executed_at: null,
          };
        }),
      )
      .execute();
  });

  return getRunDetail(db, runId);
}

export async function updateRunItemResult(
  db: Kysely<Database>,
  runItemId: string,
  actorUserId: string | null,
  input: UpdateRunItemInput,
) {
  const updatedRow = await db.transaction().execute(async (trx) => {
    const existing = await trx
      .selectFrom('run_items')
      .selectAll()
      .where('id', '=', runItemId)
      .executeTakeFirst();

    if (!existing) {
      throw new ServiceHttpError(404, 'Run item not found');
    }

    const parentRun = await trx
      .selectFrom('test_runs')
      .select(['id', 'status'])
      .where('id', '=', existing.run_id)
      .executeTakeFirstOrThrow();

    if (parentRun.status === 'closed') {
      throw new ServiceHttpError(400, 'Cannot modify items in a closed test run');
    }

    const snapshot = JSON.parse(existing.snapshot_json) as RunItemSnapshot;

    let nextItemResults: SubItemResult[] | null = null;
    if (input.subItemPatch) {
      let currentResults: SubItemResult[] = [];
      if (existing.item_results_json) {
        try {
          currentResults = JSON.parse(existing.item_results_json) as SubItemResult[];
        } catch {
          currentResults = [];
        }
      }
      const map = new Map(currentResults.map((r) => [r.itemId, r]));
      map.set(input.subItemPatch.itemId, input.subItemPatch);
      nextItemResults = Array.from(map.values());
    } else if (input.itemResults !== undefined) {
      nextItemResults = input.itemResults;
    }

    let nextStatus = input.status ?? existing.status;
    if (
      input.status === undefined &&
      snapshot.kind === 'checklist' &&
      nextItemResults !== null
    ) {
      nextStatus = computeChecklistStatus(
        snapshot.checklistItems.length,
        nextItemResults,
      );
    }

    const now = new Date().toISOString();
    await trx
      .updateTable('run_items')
      .set({
        status: nextStatus,
        item_results_json:
          nextItemResults !== null
            ? JSON.stringify(nextItemResults)
            : existing.item_results_json,
        actual_result:
          input.actualResult !== undefined ? input.actualResult : existing.actual_result,
        comment: input.comment !== undefined ? input.comment : existing.comment,
        executed_by: actorUserId,
        executed_at: now,
      })
      .where('id', '=', runItemId)
      .execute();

    return trx
      .selectFrom('run_items')
      .selectAll()
      .where('id', '=', runItemId)
      .executeTakeFirstOrThrow();
  });

  const [issueLinks, attachments, allStatuses] = await Promise.all([
    db
      .selectFrom('issue_links')
      .selectAll()
      .where('run_item_id', '=', runItemId)
      .orderBy('created_at', 'asc')
      .execute(),
    db
      .selectFrom('attachments')
      .selectAll()
      .where('run_item_id', '=', runItemId)
      .orderBy('created_at', 'asc')
      .execute(),
    db
      .selectFrom('run_items')
      .select('status')
      .where('run_id', '=', updatedRow.run_id)
      .execute(),
  ]);

  return {
    runItem: serializeRunItem(updatedRow, issueLinks, attachments),
    stats: computeRunStats(allStatuses.map((s) => s.status)),
  };
}
