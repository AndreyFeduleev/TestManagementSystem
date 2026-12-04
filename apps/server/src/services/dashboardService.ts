import type { Kysely } from 'kysely';
import type { ProjectDashboardResponse, RunItemStatus } from '@testfed/shared';
import type { Database } from '../db/types.js';
import { getAutomationAnalytics } from './automationAnalyticsService.js';
import { ServiceHttpError } from './repositoryService.js';
import { computeRunStats } from './runsService.js';

export async function getProjectDashboard(
  db: Kysely<Database>,
  projectId: string,
): Promise<ProjectDashboardResponse> {
  const project = await db
    .selectFrom('projects')
    .select(['id', 'key', 'name', 'description'])
    .where('id', '=', projectId)
    .executeTakeFirst();

  if (!project) {
    throw new ServiceHttpError(404, 'Project not found');
  }

  const [items, runs, analytics, recentIssues, issueCountRow] = await Promise.all([
    db
      .selectFrom('test_items')
      .select(['kind', 'priority', 'automation_status'])
      .where('project_id', '=', projectId)
      .where('deleted_at', 'is', null)
      .execute(),
    db
      .selectFrom('test_runs')
      .selectAll()
      .where('project_id', '=', projectId)
      .orderBy('created_at', 'desc')
      .execute(),
    getAutomationAnalytics(db, projectId, { limit: 20 }),
    db
      .selectFrom('issue_links')
      .select([
        'id',
        'provider',
        'external_key',
        'external_url',
        'cached_title',
        'cached_status',
        'created_at',
      ])
      .where('project_id', '=', projectId)
      .orderBy('created_at', 'desc')
      .limit(8)
      .execute(),
    db
      .selectFrom('issue_links')
      .select((eb) => eb.fn.count<number>('id').as('cnt'))
      .where('project_id', '=', projectId)
      .executeTakeFirst(),
  ]);

  let casesCount = 0;
  let checklistsCount = 0;
  let automatedCount = 0;
  let toAutomateCount = 0;
  let manualCount = 0;
  const byPriority = { critical: 0, high: 0, medium: 0, low: 0 };

  for (const it of items) {
    if (it.kind === 'case') casesCount += 1;
    else checklistsCount += 1;

    if (it.automation_status === 'automated') automatedCount += 1;
    else manualCount += 1;

    byPriority[it.priority] += 1;
  }

  const totalItems = items.length;
  const automationCoveragePct =
    totalItems > 0 ? Math.round((automatedCount / totalItems) * 100) : 0;

  const recentRunRows = runs.slice(0, 5);
  const recentRunIds = recentRunRows.map((r) => r.id);
  const runItemStatuses =
    recentRunIds.length > 0
      ? await db
          .selectFrom('run_items')
          .select(['run_id', 'status'])
          .where('run_id', 'in', recentRunIds)
          .execute()
      : [];

  const statusesByRun = new Map<string, RunItemStatus[]>();
  for (const row of runItemStatuses) {
    const list = statusesByRun.get(row.run_id) ?? [];
    list.push(row.status);
    statusesByRun.set(row.run_id, list);
  }

  const openRunsCount = runs.filter((r) => r.status === 'open').length;
  const closedRunsCount = runs.length - openRunsCount;

  const lastPoint =
    analytics.trend.length > 0 ? analytics.trend[analytics.trend.length - 1]! : null;

  return {
    project: {
      id: project.id,
      key: project.key,
      name: project.name,
      description: project.description,
    },
    repository: {
      totalItems,
      casesCount,
      checklistsCount,
      automatedCount,
      toAutomateCount,
      manualCount,
      automationCoveragePct,
      byPriority,
    },
    runs: {
      totalRuns: runs.length,
      openRunsCount,
      closedRunsCount,
      recentRuns: recentRunRows.map((r) => ({
        id: r.id,
        title: r.title,
        environment: r.environment,
        status: r.status,
        createdAt: r.created_at,
        stats: computeRunStats(statusesByRun.get(r.id) ?? []),
      })),
    },
    automation: {
      totalRuns: analytics.summary.totalRuns,
      avgPassRatePct: analytics.summary.avgPassRatePct,
      flakyTestsCount: analytics.summary.flakyTestsCount,
      lastRun: lastPoint
        ? {
            id: lastPoint.runId,
            title: lastPoint.title,
            status: lastPoint.status,
            branch: lastPoint.branch,
            passRatePct: lastPoint.passRatePct,
            createdAt: lastPoint.createdAt,
          }
        : null,
    },
    issues: {
      totalLinkedIssues: Number(issueCountRow?.cnt ?? 0),
      recentIssues: recentIssues.map((iss) => ({
        id: iss.id,
        provider: iss.provider,
        externalKey: iss.external_key,
        externalUrl: iss.external_url,
        cachedTitle: iss.cached_title,
        cachedStatus: iss.cached_status,
        createdAt: iss.created_at,
      })),
    },
  };
}
