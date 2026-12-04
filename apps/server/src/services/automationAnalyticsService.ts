import type { Kysely } from 'kysely';
import type {
  AutomationAnalyticsResponse,
  AutomationResultStatus,
  AutomationTrendPoint,
  FlakyTestSummary,
  TestItemAutomationHistoryEntry,
} from '@testfed/shared';
import type { Database } from '../db/types.js';

function isPassLike(status: AutomationResultStatus): boolean {
  return status === 'passed' || status === 'flaky';
}

function isFailLike(status: AutomationResultStatus): boolean {
  return status === 'failed' || status === 'timed_out' || status === 'interrupted';
}

export async function getAutomationAnalytics(
  db: Kysely<Database>,
  projectId: string,
  options: { branch?: string; limit?: number } = {},
): Promise<AutomationAnalyticsResponse> {
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);

  let runsQuery = db
    .selectFrom('automation_runs')
    .selectAll()
    .where('project_id', '=', projectId)
    .orderBy('created_at', 'desc')
    .limit(limit);

  if (options.branch) {
    runsQuery = runsQuery.where('branch', '=', options.branch);
  }

  const recentRunsDesc = await runsQuery.execute();
  if (recentRunsDesc.length === 0) {
    return {
      summary: {
        totalRuns: 0,
        avgPassRatePct: 0,
        avgDurationMs: 0,
        failedRunsCount: 0,
        flakyTestsCount: 0,
      },
      trend: [],
      flakyTests: [],
    };
  }

  const runsChronological = [...recentRunsDesc].reverse();
  const trend: AutomationTrendPoint[] = runsChronological.map((r) => {
    const passRatePct =
      r.total_count > 0 ? Math.round(((r.passed_count + r.flaky_count) / r.total_count) * 100) : 0;
    return {
      runId: r.id,
      title: r.title,
      branch: r.branch,
      ciProvider: r.ci_provider,
      status: r.status,
      totalCount: r.total_count,
      passedCount: r.passed_count,
      failedCount: r.failed_count,
      flakyCount: r.flaky_count,
      passRatePct,
      durationMs: r.duration_ms,
      createdAt: r.created_at,
    };
  });

  const avgPassRatePct = Math.round(
    trend.reduce((acc, p) => acc + p.passRatePct, 0) / trend.length,
  );
  const avgDurationMs = Math.round(
    trend.reduce((acc, p) => acc + p.durationMs, 0) / trend.length,
  );
  const failedRunsCount = trend.filter((p) => p.status !== 'passed').length;

  const runIds = runsChronological.map((r) => r.id);
  const runOrderIndex = new Map(runIds.map((id, idx) => [id, idx]));

  const resultRows = await db
    .selectFrom('automation_results')
    .selectAll()
    .where('automation_run_id', 'in', runIds)
    .orderBy('created_at', 'asc')
    .execute();

  // Sort results chronologically by run order, then created_at
  resultRows.sort((a, b) => {
    const idxDiff =
      (runOrderIndex.get(a.automation_run_id) ?? 0) -
      (runOrderIndex.get(b.automation_run_id) ?? 0);
    if (idxDiff !== 0) return idxDiff;
    return a.created_at.localeCompare(b.created_at);
  });

  const groups = new Map<string, typeof resultRows>();
  for (const row of resultRows) {
    const key =
      row.test_item_id ??
      row.matched_code ??
      `${row.file_path ?? ''}::${row.title}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const flakyTests: FlakyTestSummary[] = [];
  for (const [key, entries] of groups.entries()) {
    let failCount = 0;
    let flakyCount = 0;
    let totalRetries = 0;
    let flipCount = 0;
    let prevPolarity: 'pass' | 'fail' | null = null;

    for (const e of entries) {
      if (isFailLike(e.status)) failCount += 1;
      if (e.status === 'flaky') flakyCount += 1;
      totalRetries += e.retry_count;

      const curPolarity = isPassLike(e.status)
        ? 'pass'
        : isFailLike(e.status)
          ? 'fail'
          : null;
      if (curPolarity) {
        if (prevPolarity && prevPolarity !== curPolarity) {
          flipCount += 1;
        }
        prevPolarity = curPolarity;
      }
    }

    const totalRuns = entries.length;
    const isFlaky =
      flakyCount > 0 || flipCount > 0 || (totalRetries > 0 && failCount < totalRuns);
    if (!isFlaky) continue;

    const latest = entries[entries.length - 1]!;
    const rawScore =
      flakyCount * 30 +
      flipCount * 25 +
      Math.min(totalRetries * 10, 30) +
      (failCount > 0 && failCount < totalRuns ? 15 : 0);
    const flakinessScore = Math.min(100, Math.max(10, rawScore));

    flakyTests.push({
      key,
      testItemId: latest.test_item_id,
      matchedCode: latest.matched_code,
      title: latest.title,
      filePath: latest.file_path,
      totalRuns,
      failCount,
      flakyCount,
      flipCount,
      totalRetries,
      flakinessScore,
      lastStatus: latest.status,
      lastSeenAt: latest.created_at,
    });
  }

  flakyTests.sort(
    (a, b) =>
      b.flakinessScore - a.flakinessScore ||
      b.flipCount - a.flipCount ||
      b.totalRetries - a.totalRetries,
  );

  return {
    summary: {
      totalRuns: trend.length,
      avgPassRatePct,
      avgDurationMs,
      failedRunsCount,
      flakyTestsCount: flakyTests.length,
    },
    trend,
    flakyTests: flakyTests.slice(0, 15),
  };
}

export async function getTestItemAutomationHistory(
  db: Kysely<Database>,
  testItemId: string,
  limit = 15,
): Promise<TestItemAutomationHistoryEntry[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 50);
  const rows = await db
    .selectFrom('automation_results')
    .innerJoin('automation_runs', 'automation_runs.id', 'automation_results.automation_run_id')
    .select([
      'automation_results.id as resultId',
      'automation_results.automation_run_id as automationRunId',
      'automation_runs.title as runTitle',
      'automation_runs.ci_provider as ciProvider',
      'automation_runs.branch as branch',
      'automation_runs.commit_sha as commitSha',
      'automation_runs.build_url as buildUrl',
      'automation_results.status as status',
      'automation_results.duration_ms as durationMs',
      'automation_results.retry_count as retryCount',
      'automation_results.error_message as errorMessage',
      'automation_results.created_at as createdAt',
    ])
    .where('automation_results.test_item_id', '=', testItemId)
    .orderBy('automation_results.created_at', 'desc')
    .limit(safeLimit)
    .execute();

  return rows;
}
