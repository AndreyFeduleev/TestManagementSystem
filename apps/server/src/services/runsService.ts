import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import {
  computeChecklistStatus,
  type AutomationAttachmentRecord,
  type BulkAssignRunItemsInput,
  type CreateCrossProjectRunInput,
  type CreateRunInput,
  type Priority,
  type RerunFailedInput,
  type RunItemAutomationSummary,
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
  TestItemsTable,
  TestRunsTable,
  TestStepsTable,
} from '../db/types.js';
import { collectDescendantSuiteIds } from './csvService.js';
import { parseSharedStepsJson } from './libraryService.js';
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
    planId: row.plan_id,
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
  lastAutomation: RunItemAutomationSummary | null = null,
  assignedUser: { id: string; displayName: string } | null = null,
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
    resultSource: row.result_source,
    automationResultId: row.automation_result_id,
    assignedTo: row.assigned_to,
    assignedToName: assignedUser?.displayName ?? null,
    lastAutomation,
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

async function loadAssignedUsersMap(
  db: Kysely<Database>,
  userIds: string[],
): Promise<Map<string, { id: string; displayName: string }>> {
  const map = new Map<string, { id: string; displayName: string }>();
  if (userIds.length === 0) return map;
  const rows = await db
    .selectFrom('users')
    .select(['id', 'display_name'])
    .where('id', 'in', userIds)
    .execute();
  for (const r of rows) {
    map.set(r.id, { id: r.id, displayName: r.display_name });
  }
  return map;
}

async function loadLastAutomationMap(
  db: Kysely<Database>,
  automationResultIds: string[],
): Promise<Map<string, RunItemAutomationSummary>> {
  const map = new Map<string, RunItemAutomationSummary>();
  if (automationResultIds.length === 0) return map;

  const [rows, attRows] = await Promise.all([
    db
      .selectFrom('automation_results')
      .innerJoin('automation_runs', 'automation_runs.id', 'automation_results.automation_run_id')
      .select([
        'automation_results.id as resultId',
        'automation_results.automation_run_id as automationRunId',
        'automation_runs.ci_provider as ciProvider',
        'automation_runs.title as runTitle',
        'automation_runs.branch as branch',
        'automation_runs.commit_sha as commitSha',
        'automation_runs.build_number as buildNumber',
        'automation_runs.build_url as buildUrl',
        'automation_results.status as status',
        'automation_results.duration_ms as durationMs',
        'automation_results.retry_count as retryCount',
        'automation_results.error_message as errorMessage',
        'automation_results.stack_trace as stackTrace',
        'automation_results.created_at as createdAt',
      ])
      .where('automation_results.id', 'in', automationResultIds)
      .execute(),
    db
      .selectFrom('automation_attachments')
      .selectAll()
      .where('automation_result_id', 'in', automationResultIds)
      .orderBy('created_at', 'asc')
      .execute(),
  ]);

  const attByResult = new Map<string, AutomationAttachmentRecord[]>();
  for (const att of attRows) {
    const list = attByResult.get(att.automation_result_id) ?? [];
    list.push({
      id: att.id,
      fileName: att.file_name,
      mimeType: att.mime_type,
      sizeBytes: att.size_bytes,
      createdAt: att.created_at,
    });
    attByResult.set(att.automation_result_id, list);
  }

  for (const r of rows) {
    map.set(r.resultId, {
      resultId: r.resultId,
      automationRunId: r.automationRunId,
      ciProvider: r.ciProvider,
      runTitle: r.runTitle,
      branch: r.branch,
      commitSha: r.commitSha,
      buildNumber: r.buildNumber,
      buildUrl: r.buildUrl,
      status: r.status,
      durationMs: r.durationMs,
      retryCount: r.retryCount,
      errorMessage: r.errorMessage,
      stackTrace: r.stackTrace,
      attachments: attByResult.get(r.resultId) ?? [],
      createdAt: r.createdAt,
    });
  }

  return map;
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
  const automationResultIds = Array.from(
    new Set(
      runItems
        .map((r) => r.automation_result_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const assignedUserIds = Array.from(
    new Set(
      runItems
        .map((r) => r.assigned_to)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const [issueLinks, attachments, lastAutomationMap, assignedUsersMap] = await Promise.all([
    runItemIds.length > 0
      ? db
          .selectFrom('issue_links')
          .selectAll()
          .where('run_item_id', 'in', runItemIds)
          .orderBy('created_at', 'asc')
          .execute()
      : Promise.resolve([]),
    runItemIds.length > 0
      ? db
          .selectFrom('attachments')
          .selectAll()
          .where('run_item_id', 'in', runItemIds)
          .orderBy('created_at', 'asc')
          .execute()
      : Promise.resolve([]),
    loadLastAutomationMap(db, automationResultIds),
    loadAssignedUsersMap(db, assignedUserIds),
  ]);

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
        r.automation_result_id ? (lastAutomationMap.get(r.automation_result_id) ?? null) : null,
        r.assigned_to ? (assignedUsersMap.get(r.assigned_to) ?? null) : null,
      ),
    ),
  };
}

async function buildSnapshotsMap(db: Kysely<Database>, items: TestItemsTable[]) {
  const snapshots = new Map<string, RunItemSnapshot>();
  if (items.length === 0) return snapshots;

  const selectedIds = items.map((i) => i.id);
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

  const sharedStepIds = Array.from(
    new Set(
      steps.map((s) => s.shared_step_id).filter((id): id is string => Boolean(id)),
    ),
  );
  const sharedStepsMap = new Map<
    string,
    { title: string; steps: { action: string; expectedResult: string }[] }
  >();
  if (sharedStepIds.length > 0) {
    const sharedRows = await db
      .selectFrom('shared_steps')
      .select(['id', 'title', 'steps_json'])
      .where('id', 'in', sharedStepIds)
      .execute();
    for (const sr of sharedRows) {
      sharedStepsMap.set(sr.id, {
        title: sr.title,
        steps: parseSharedStepsJson(sr.steps_json),
      });
    }
  }

  for (const item of items) {
    const expandedSteps: {
      id: string;
      position: number;
      action: string;
      expectedResult: string;
    }[] = [];
    for (const s of stepsByItem.get(item.id) ?? []) {
      const shared = s.shared_step_id ? sharedStepsMap.get(s.shared_step_id) : undefined;
      if (shared && shared.steps.length > 0) {
        for (let idx = 0; idx < shared.steps.length; idx++) {
          const sub = shared.steps[idx]!;
          expandedSteps.push({
            id: `${s.id}:${idx}`,
            position: expandedSteps.length,
            action: `[${shared.title}] ${sub.action}`,
            expectedResult: sub.expectedResult,
          });
        }
      } else {
        expandedSteps.push({
          id: s.id,
          position: expandedSteps.length,
          action: s.action,
          expectedResult: s.expected_result,
        });
      }
    }

    snapshots.set(item.id, {
      code: item.code,
      kind: item.kind,
      title: item.title,
      description: item.description,
      preconditions: item.preconditions,
      priority: item.priority,
      tags: tagsByItem.get(item.id) ?? [],
      steps: expandedSteps,
      checklistItems: (checklistByItem.get(item.id) ?? []).map((c) => ({
        id: c.id,
        section: c.section,
        position: c.position,
        title: c.title,
        expectedHint: c.expected_hint,
      })),
    });
  }

  return snapshots;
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

  if (input.planId) {
    const plan = await db
      .selectFrom('test_plans')
      .select('id')
      .where('id', '=', input.planId)
      .where('project_id', '=', projectId)
      .executeTakeFirst();
    if (!plan) {
      throw new ServiceHttpError(404, 'Test plan not found');
    }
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

  return insertRunWithSnapshots(db, {
    projectId,
    title: input.title,
    description: input.description ?? null,
    environment: input.environment ?? null,
    planId: input.planId ?? null,
    actorUserId,
    selectedItems,
  });
}

async function insertRunWithSnapshots(
  db: Kysely<Database>,
  opts: {
    projectId: string;
    title: string;
    description: string | null;
    environment: string | null;
    planId: string | null;
    actorUserId: string | null;
    selectedItems: TestItemsTable[];
  },
) {
  const snapshots = await buildSnapshotsMap(db, opts.selectedItems);
  const runId = crypto.randomUUID();
  const now = new Date().toISOString();

  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('test_runs')
      .values({
        id: runId,
        project_id: opts.projectId,
        title: opts.title,
        description: opts.description,
        environment: opts.environment,
        status: 'open',
        plan_id: opts.planId,
        created_by: opts.actorUserId,
        created_at: now,
        closed_at: null,
      })
      .execute();

    await trx
      .insertInto('run_items')
      .values(
        opts.selectedItems.map((item) => ({
          id: crypto.randomUUID(),
          run_id: runId,
          test_item_id: item.id,
          snapshot_json: JSON.stringify(snapshots.get(item.id)),
          status: 'untested' as const,
          item_results_json: null,
          actual_result: null,
          comment: null,
          executed_by: null,
          executed_at: null,
          result_source: null,
          automation_result_id: null,
          assigned_to: null,
        })),
      )
      .execute();
  });

  return getRunDetail(db, runId);
}

export async function createCrossProjectTestRun(
  db: Kysely<Database>,
  actorUserId: string | null,
  input: CreateCrossProjectRunInput,
) {
  const uniqueProjectIds = Array.from(new Set(input.projectIds));
  const projects = await db
    .selectFrom('projects')
    .select('id')
    .where('id', 'in', uniqueProjectIds)
    .execute();

  if (projects.length !== uniqueProjectIds.length) {
    throw new ServiceHttpError(404, 'One or more projects not found');
  }

  let query = db
    .selectFrom('test_items')
    .selectAll()
    .where('project_id', 'in', uniqueProjectIds)
    .where('deleted_at', 'is', null);

  if (input.itemIds && input.itemIds.length > 0) {
    query = query.where('id', 'in', input.itemIds);
  }

  const selectedItems = await query
    .orderBy('position', 'asc')
    .orderBy('created_at', 'asc')
    .execute();

  if (selectedItems.length === 0) {
    throw new ServiceHttpError(400, 'No active test items selected for run');
  }

  return insertRunWithSnapshots(db, {
    projectId: uniqueProjectIds[0]!,
    title: input.title,
    description: input.description ?? null,
    environment: input.environment ?? null,
    planId: null,
    actorUserId,
    selectedItems,
  });
}

export async function rerunTestRun(
  db: Kysely<Database>,
  sourceRunId: string,
  actorUserId: string | null,
  input: RerunFailedInput,
) {
  const sourceRun = await db
    .selectFrom('test_runs')
    .selectAll()
    .where('id', '=', sourceRunId)
    .executeTakeFirst();

  if (!sourceRun) {
    throw new ServiceHttpError(404, 'Test run not found');
  }

  const matchedRunItems = await db
    .selectFrom('run_items')
    .selectAll()
    .where('run_id', '=', sourceRunId)
    .where('status', 'in', input.statuses)
    .execute();

  if (matchedRunItems.length === 0) {
    throw new ServiceHttpError(400, 'No matching items to rerun');
  }

  const sourceTestItemIds = Array.from(
    new Set(
      matchedRunItems
        .map((ri) => ri.test_item_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const activeItems =
    sourceTestItemIds.length > 0
      ? await db
          .selectFrom('test_items')
          .selectAll()
          .where('id', 'in', sourceTestItemIds)
          .where('deleted_at', 'is', null)
          .execute()
      : [];

  const freshSnapshots = await buildSnapshotsMap(db, activeItems);

  const matchedIds = matchedRunItems.map((ri) => ri.id);
  const sourceLinks = await db
    .selectFrom('issue_links')
    .selectAll()
    .where('run_item_id', 'in', matchedIds)
    .orderBy('created_at', 'asc')
    .execute();

  const linksByOldRunItem = new Map<string, IssueLinksTable[]>();
  for (const link of sourceLinks) {
    if (!link.run_item_id) continue;
    const list = linksByOldRunItem.get(link.run_item_id) ?? [];
    list.push(link);
    linksByOldRunItem.set(link.run_item_id, list);
  }

  const newRunId = crypto.randomUUID();
  const now = new Date().toISOString();
  const newTitle = input.title?.trim() || `${sourceRun.title} (Retest)`;
  const newEnv = input.environment !== undefined ? input.environment : sourceRun.environment;

  await db.transaction().execute(async (trx) => {
    await trx
      .insertInto('test_runs')
      .values({
        id: newRunId,
        project_id: sourceRun.project_id,
        title: newTitle,
        description: sourceRun.description,
        environment: newEnv,
        status: 'open',
        plan_id: sourceRun.plan_id,
        created_by: actorUserId,
        created_at: now,
        closed_at: null,
      })
      .execute();

    const newRunItemsRows: {
      id: string;
      run_id: string;
      test_item_id: string | null;
      snapshot_json: string;
      status: 'untested';
      item_results_json: null;
      actual_result: null;
      comment: null;
      executed_by: null;
      executed_at: null;
      result_source: null;
      automation_result_id: null;
      assigned_to: null;
    }[] = [];

    const copiedIssueLinks: {
      id: string;
      project_id: string;
      test_item_id: string | null;
      run_item_id: string;
      provider: IssueLinksTable['provider'];
      external_key: string;
      external_url: string | null;
      cached_title: string | null;
      cached_status: string | null;
      synced_at: string | null;
      created_at: string;
    }[] = [];

    for (const oldItem of matchedRunItems) {
      const newRunItemId = crypto.randomUUID();
      const fresh = oldItem.test_item_id ? freshSnapshots.get(oldItem.test_item_id) : undefined;
      newRunItemsRows.push({
        id: newRunItemId,
        run_id: newRunId,
        test_item_id: fresh ? oldItem.test_item_id : null,
        snapshot_json: fresh ? JSON.stringify(fresh) : oldItem.snapshot_json,
        status: 'untested',
        item_results_json: null,
        actual_result: null,
        comment: null,
        executed_by: null,
        executed_at: null,
        result_source: null,
        automation_result_id: null,
        assigned_to: null,
      });

      for (const link of linksByOldRunItem.get(oldItem.id) ?? []) {
        copiedIssueLinks.push({
          id: crypto.randomUUID(),
          project_id: link.project_id,
          test_item_id: fresh ? oldItem.test_item_id : null,
          run_item_id: newRunItemId,
          provider: link.provider,
          external_key: link.external_key,
          external_url: link.external_url,
          cached_title: link.cached_title,
          cached_status: link.cached_status,
          synced_at: link.synced_at,
          created_at: now,
        });
      }
    }

    await trx.insertInto('run_items').values(newRunItemsRows).execute();
    if (copiedIssueLinks.length > 0) {
      await trx.insertInto('issue_links').values(copiedIssueLinks).execute();
    }
  });

  return getRunDetail(db, newRunId);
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

    if (input.assignedTo !== undefined && input.assignedTo !== null) {
      const targetUser = await trx
        .selectFrom('users')
        .select(['id', 'is_active'])
        .where('id', '=', input.assignedTo)
        .executeTakeFirst();
      if (!targetUser || targetUser.is_active !== 1) {
        throw new ServiceHttpError(400, 'Assigned user not found or inactive');
      }
    }

    const isStatusChange =
      input.status !== undefined ||
      input.subItemPatch !== undefined ||
      input.itemResults !== undefined;

    const isExecutionChange =
      isStatusChange || input.actualResult !== undefined || input.comment !== undefined;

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
        executed_by: isExecutionChange ? actorUserId : existing.executed_by,
        executed_at: isExecutionChange ? now : existing.executed_at,
        result_source: isStatusChange ? 'manual' : existing.result_source,
        assigned_to: input.assignedTo !== undefined ? input.assignedTo : existing.assigned_to,
      })
      .where('id', '=', runItemId)
      .execute();

    return trx
      .selectFrom('run_items')
      .selectAll()
      .where('id', '=', runItemId)
      .executeTakeFirstOrThrow();
  });

  const [issueLinks, attachments, allStatuses, lastAutomationMap, assignedUsersMap] =
    await Promise.all([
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
      updatedRow.automation_result_id
        ? loadLastAutomationMap(db, [updatedRow.automation_result_id])
        : Promise.resolve(new Map<string, RunItemAutomationSummary>()),
      updatedRow.assigned_to
        ? loadAssignedUsersMap(db, [updatedRow.assigned_to])
        : Promise.resolve(new Map<string, { id: string; displayName: string }>()),
    ]);

  return {
    runItem: serializeRunItem(
      updatedRow,
      issueLinks,
      attachments,
      updatedRow.automation_result_id
        ? (lastAutomationMap.get(updatedRow.automation_result_id) ?? null)
        : null,
      updatedRow.assigned_to ? (assignedUsersMap.get(updatedRow.assigned_to) ?? null) : null,
    ),
    stats: computeRunStats(allStatuses.map((s) => s.status)),
  };
}

export async function bulkAssignRunItems(
  db: Kysely<Database>,
  runId: string,
  input: BulkAssignRunItemsInput,
): Promise<{ updatedCount: number }> {
  const run = await db
    .selectFrom('test_runs')
    .select(['id', 'status'])
    .where('id', '=', runId)
    .executeTakeFirst();

  if (!run) {
    throw new ServiceHttpError(404, 'Test run not found');
  }
  if (run.status === 'closed') {
    throw new ServiceHttpError(400, 'Cannot modify items in a closed test run');
  }

  if (input.assignedTo !== null) {
    const targetUser = await db
      .selectFrom('users')
      .select(['id', 'is_active'])
      .where('id', '=', input.assignedTo)
      .executeTakeFirst();
    if (!targetUser || targetUser.is_active !== 1) {
      throw new ServiceHttpError(400, 'Assigned user not found or inactive');
    }
  }

  const res = await db
    .updateTable('run_items')
    .set({ assigned_to: input.assignedTo })
    .where('run_id', '=', runId)
    .where('id', 'in', input.runItemIds)
    .executeTakeFirst();

  return { updatedCount: Number(res.numUpdatedRows ?? 0) };
}
