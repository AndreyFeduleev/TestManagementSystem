import crypto from 'node:crypto';
import type { Kysely } from 'kysely';
import type {
  CreateTestPlanInput,
  RunComparisonEntry,
  RunComparisonResponse,
  RunDiffCategory,
  RunItemStatus,
  TestPlanSummary,
  UpdateTestPlanInput,
} from '@testfed/shared';
import type { Database, TestPlansTable } from '../db/types.js';
import { ServiceHttpError } from './repositoryService.js';
import { computeRunStats, type RunItemSnapshot } from './runsService.js';

function buildPlanSummary(
  plan: TestPlansTable,
  runs: Array<{ id: string; status: 'open' | 'closed' }>,
  statuses: RunItemStatus[],
): TestPlanSummary {
  const stats = computeRunStats(statuses);
  const completedCount = stats.total - stats.untested;
  const passRatePct =
    stats.total > 0 ? Math.round((stats.passed / stats.total) * 100) : 0;
  const progressPct =
    stats.total > 0 ? Math.round((completedCount / stats.total) * 100) : 0;
  const openRunCount = runs.filter((r) => r.status === 'open').length;

  return {
    id: plan.id,
    projectId: plan.project_id,
    title: plan.title,
    description: plan.description,
    status: plan.status,
    dueDate: plan.due_date,
    createdBy: plan.created_by,
    createdAt: plan.created_at,
    updatedAt: plan.updated_at,
    runCount: runs.length,
    openRunCount,
    passRatePct,
    progressPct,
    stats,
  };
}

export async function listTestPlans(
  db: Kysely<Database>,
  projectId: string,
): Promise<TestPlanSummary[]> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const plans = await db
    .selectFrom('test_plans')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('created_at', 'desc')
    .execute();

  if (plans.length === 0) return [];

  const planIds = plans.map((p) => p.id);
  const runs = await db
    .selectFrom('test_runs')
    .select(['id', 'plan_id', 'status'])
    .where('plan_id', 'in', planIds)
    .execute();

  const runsByPlan = new Map<string, Array<{ id: string; status: 'open' | 'closed' }>>();
  for (const r of runs) {
    if (!r.plan_id) continue;
    const list = runsByPlan.get(r.plan_id) ?? [];
    list.push({ id: r.id, status: r.status });
    runsByPlan.set(r.plan_id, list);
  }

  const runIds = runs.map((r) => r.id);
  const statusesByRun = new Map<string, RunItemStatus[]>();
  if (runIds.length > 0) {
    const items = await db
      .selectFrom('run_items')
      .select(['run_id', 'status'])
      .where('run_id', 'in', runIds)
      .execute();
    for (const it of items) {
      const list = statusesByRun.get(it.run_id) ?? [];
      list.push(it.status);
      statusesByRun.set(it.run_id, list);
    }
  }

  return plans.map((plan) => {
    const planRuns = runsByPlan.get(plan.id) ?? [];
    const statuses: RunItemStatus[] = [];
    for (const pr of planRuns) {
      const s = statusesByRun.get(pr.id);
      if (s) statuses.push(...s);
    }
    return buildPlanSummary(plan, planRuns, statuses);
  });
}

export async function createTestPlan(
  db: Kysely<Database>,
  projectId: string,
  userId: string | null,
  input: CreateTestPlanInput,
): Promise<TestPlanSummary> {
  const project = await db
    .selectFrom('projects')
    .select('id')
    .where('id', '=', projectId)
    .executeTakeFirst();
  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const now = new Date().toISOString();
  const row: TestPlansTable = {
    id: crypto.randomUUID(),
    project_id: projectId,
    title: input.title,
    description: input.description ?? null,
    status: 'active',
    due_date: input.dueDate ?? null,
    created_by: userId,
    created_at: now,
    updated_at: now,
  };

  await db.insertInto('test_plans').values(row).execute();
  return buildPlanSummary(row, [], []);
}

export async function updateTestPlan(
  db: Kysely<Database>,
  planId: string,
  input: UpdateTestPlanInput,
): Promise<TestPlanSummary> {
  const existing = await db
    .selectFrom('test_plans')
    .selectAll()
    .where('id', '=', planId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Test plan not found');
  }

  const now = new Date().toISOString();
  const updates: Partial<TestPlansTable> = {
    updated_at: now,
  };
  if (input.title !== undefined) updates.title = input.title;
  if (input.description !== undefined) updates.description = input.description;
  if (input.status !== undefined) updates.status = input.status;
  if (input.dueDate !== undefined) updates.due_date = input.dueDate;

  await db
    .updateTable('test_plans')
    .set(updates)
    .where('id', '=', planId)
    .execute();

  const plans = await listTestPlans(db, existing.project_id);
  const found = plans.find((p) => p.id === planId);
  if (!found) {
    throw new ServiceHttpError(404, 'Test plan not found');
  }
  return found;
}

export async function deleteTestPlan(
  db: Kysely<Database>,
  planId: string,
): Promise<{ projectId: string }> {
  const existing = await db
    .selectFrom('test_plans')
    .select(['id', 'project_id'])
    .where('id', '=', planId)
    .executeTakeFirst();
  if (!existing) {
    throw new ServiceHttpError(404, 'Test plan not found');
  }

  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable('test_runs')
      .set({ plan_id: null })
      .where('plan_id', '=', planId)
      .execute();

    await trx
      .deleteFrom('test_plans')
      .where('id', '=', planId)
      .execute();
  });

  return { projectId: existing.project_id };
}

const CATEGORY_ORDER: Record<RunDiffCategory, number> = {
  regression: 0,
  fixed: 1,
  changed: 2,
  added: 3,
  removed: 4,
  unchanged: 5,
};

function classifyDiff(
  baseStatus: RunItemStatus | null,
  targetStatus: RunItemStatus | null,
): RunDiffCategory {
  if (!baseStatus && targetStatus) return 'added';
  if (baseStatus && !targetStatus) return 'removed';
  if (baseStatus === targetStatus) return 'unchanged';
  if (
    baseStatus === 'passed' &&
    (targetStatus === 'failed' || targetStatus === 'blocked')
  ) {
    return 'regression';
  }
  if (
    (baseStatus === 'failed' || baseStatus === 'blocked') &&
    targetStatus === 'passed'
  ) {
    return 'fixed';
  }
  return 'changed';
}

function parseSnapshotCodeTitle(snapshotJson: string): { code: string; title: string } {
  try {
    const parsed = JSON.parse(snapshotJson) as Partial<RunItemSnapshot>;
    return {
      code: parsed.code ?? 'UNKNOWN',
      title: parsed.title ?? 'Untitled',
    };
  } catch {
    return { code: 'UNKNOWN', title: 'Corrupted snapshot' };
  }
}

export async function compareTestRuns(
  db: Kysely<Database>,
  projectId: string,
  baseRunId: string,
  targetRunId: string,
): Promise<RunComparisonResponse> {
  if (!baseRunId || !targetRunId || baseRunId === targetRunId) {
    throw new ServiceHttpError(400, 'baseRunId and targetRunId must be two distinct runs');
  }

  const [baseRun, targetRun] = await Promise.all([
    db
      .selectFrom('test_runs')
      .select(['id', 'project_id', 'title', 'environment', 'created_at'])
      .where('id', '=', baseRunId)
      .where('project_id', '=', projectId)
      .executeTakeFirst(),
    db
      .selectFrom('test_runs')
      .select(['id', 'project_id', 'title', 'environment', 'created_at'])
      .where('id', '=', targetRunId)
      .where('project_id', '=', projectId)
      .executeTakeFirst(),
  ]);

  if (!baseRun || !targetRun) {
    throw new ServiceHttpError(404, 'One or both test runs were not found in this project');
  }

  const [baseItems, targetItems] = await Promise.all([
    db
      .selectFrom('run_items')
      .select(['id', 'test_item_id', 'status', 'snapshot_json'])
      .where('run_id', '=', baseRunId)
      .execute(),
    db
      .selectFrom('run_items')
      .select(['id', 'test_item_id', 'status', 'snapshot_json'])
      .where('run_id', '=', targetRunId)
      .execute(),
  ]);

  const baseMap = new Map<string, { status: RunItemStatus; code: string; title: string }>();
  for (const it of baseItems) {
    const meta = parseSnapshotCodeTitle(it.snapshot_json);
    const key = it.test_item_id ?? `${meta.code}:${it.id}`;
    baseMap.set(key, { status: it.status, ...meta });
  }

  const targetMap = new Map<string, { status: RunItemStatus; code: string; title: string }>();
  for (const it of targetItems) {
    const meta = parseSnapshotCodeTitle(it.snapshot_json);
    const key = it.test_item_id ?? `${meta.code}:${it.id}`;
    targetMap.set(key, { status: it.status, ...meta });
  }

  const allKeys = new Set<string>([...baseMap.keys(), ...targetMap.keys()]);
  const entries: RunComparisonEntry[] = [];
  const summary = {
    total: 0,
    regressions: 0,
    fixed: 0,
    added: 0,
    removed: 0,
    changed: 0,
    unchanged: 0,
  };

  for (const key of allKeys) {
    const b = baseMap.get(key);
    const t = targetMap.get(key);
    const baseStatus = b?.status ?? null;
    const targetStatus = t?.status ?? null;
    const category = classifyDiff(baseStatus, targetStatus);
    const meta = t ?? b!;

    summary.total++;
    if (category === 'regression') summary.regressions++;
    else if (category === 'fixed') summary.fixed++;
    else if (category === 'added') summary.added++;
    else if (category === 'removed') summary.removed++;
    else if (category === 'changed') summary.changed++;
    else summary.unchanged++;

    entries.push({
      testItemId: key,
      code: meta.code,
      title: meta.title,
      baseStatus,
      targetStatus,
      category,
    });
  }

  entries.sort((a, b) => {
    const orderDiff = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
    if (orderDiff !== 0) return orderDiff;
    return a.code.localeCompare(b.code, undefined, { numeric: true });
  });

  return {
    baseRun: {
      id: baseRun.id,
      title: baseRun.title,
      environment: baseRun.environment,
      createdAt: baseRun.created_at,
    },
    targetRun: {
      id: targetRun.id,
      title: targetRun.title,
      environment: targetRun.environment,
      createdAt: targetRun.created_at,
    },
    summary,
    entries,
  };
}
