import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Bug, CheckCircle2, ExternalLink, Layers, Play } from 'lucide-react';
import { api } from '../api';
import { AppSelect, Card } from '../components/ui';
import { useI18n } from '../i18n';
import type { Project, ProjectDashboardResponse, PublicUser } from '../types';

interface DashboardPageProps {
  projectId?: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

export function DashboardPage({ projectId, onNavigate }: DashboardPageProps) {
  const { t, tPriority, formatError } = useI18n();
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [data, setData] = useState<ProjectDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .listProjects()
      .then((res) => {
        setProjects(res.projects);
        if (!projectId && res.projects[0]) {
          setSelectedProjectId((prev) => prev || res.projects[0]!.id);
        }
      })
      .catch(() => {});
  }, [projectId]);

  const activeProjectId = projectId || selectedProjectId || projects[0]?.id || '';

  const load = useCallback(async () => {
    if (!activeProjectId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getProjectDashboard(activeProjectId);
      setData(res);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, formatError]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
          {data?.project.name ?? '...'}
        </span>
      </div>

      {/* Header + Sub-nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent)] font-mono text-xs font-semibold shrink-0">
            {data?.project.key ?? '...'}
          </span>
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
            {data?.project.name ?? t('loading')} — {t('navDashboard')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {projects.length > 1 && (
            <div className="w-56 max-w-full">
              <AppSelect
                size="sm"
                className="w-full"
                value={activeProjectId}
                onValueChange={(nextId) => {
                  if (projectId) {
                    onNavigate(`/projects/${nextId}/dashboard`);
                  } else {
                    setSelectedProjectId(nextId);
                  }
                }}
                options={projects.map((p) => ({
                  value: p.id,
                  label: `${p.key} — ${p.name}`,
                }))}
              />
            </div>
          )}

          {activeProjectId && (
            <div className="hidden md:inline-flex uikit-segmented">
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/repository`)}
                className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
              >
                {t('repository')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/runs`)}
                className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
              >
                {t('testRuns')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/automation`)}
                className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
              >
                {t('navAutomation')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/dashboard`)}
                className="uikit-segment uikit-segment-active px-3 py-1 text-xs cursor-pointer"
              >
                {t('navDashboard')}
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
          {error}
        </div>
      )}

      {loading || !data ? (
        <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('loading')}
        </Card>
      ) : (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-3.5 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-500" />
                <span>{t('dashboardTotalTests')}</span>
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {data.repository.totalItems}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {data.repository.casesCount} {t('kindCase')} · {data.repository.checklistsCount}{' '}
                {t('kindChecklist')}
              </div>
            </Card>

            <Card className="p-3.5 space-y-1.5">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>{t('dashboardCoverage')}</span>
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {data.repository.automationCoveragePct}%
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${data.repository.automationCoveragePct}%` }}
                />
              </div>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Play className="w-3.5 h-3.5 text-indigo-500" />
                <span>{t('dashboardOpenRuns')}</span>
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {data.runs.openRunsCount}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('statTotal')}: {data.runs.totalRuns}
              </div>
            </Card>

            <Card className="p-3.5 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-amber-500" />
                <span>{t('automationKpiPassRate')}</span>
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                {data.automation.totalRuns > 0 ? `${data.automation.avgPassRatePct}%` : '—'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('automationKpiFlaky')}: {data.automation.flakyTestsCount}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left column */}
            <div className="lg:col-span-7 space-y-4">
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t('dashboardRecentRuns')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/projects/${projectId}/runs`)}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {t('testRuns')}
                  </button>
                </div>

                {data.runs.recentRuns.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dashboardNoRuns')}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {data.runs.recentRuns.map((r) => {
                      const total = Math.max(r.stats.total, 1);
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onNavigate(`/runs/${r.id}`)}
                          className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:border-indigo-300 dark:hover:border-indigo-500/60 space-y-1.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {r.title}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-medium shrink-0 ${
                                r.status === 'open'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {r.status === 'open' ? t('open') : t('closed')}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                            <div
                              className="bg-emerald-500"
                              style={{ width: `${(r.stats.passed / total) * 100}%` }}
                            />
                            <div
                              className="bg-rose-500"
                              style={{ width: `${(r.stats.failed / total) * 100}%` }}
                            />
                            <div
                              className="bg-amber-400"
                              style={{ width: `${(r.stats.blocked / total) * 100}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>
                              {t('statPassed')}: {r.stats.passed}/{r.stats.total}
                            </span>
                            {r.stats.failed > 0 && (
                              <span className="text-rose-600 dark:text-rose-400">
                                {t('statFailed')}: {r.stats.failed}
                              </span>
                            )}
                            {r.environment && <span>{r.environment}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="p-4 space-y-2.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {t('dashboardPriorityBreakdown')}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {(['critical', 'high', 'medium', 'low'] as const).map((p) => (
                    <div
                      key={p}
                      className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                    >
                      <div className="text-slate-500 dark:text-slate-400">{tPriority(p)}</div>
                      <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                        {data.repository.byPriority[p]}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>

            {/* Right column */}
            <div className="lg:col-span-5 space-y-4">
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {t('dashboardCiSummary')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/projects/${projectId}/automation`)}
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {t('dashboardOpenCi')}
                  </button>
                </div>

                {data.automation.lastRun ? (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {data.automation.lastRun.title}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                          data.automation.lastRun.status === 'passed'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                      >
                        {data.automation.lastRun.passRatePct}%
                      </span>
                    </div>
                    {data.automation.lastRun.branch && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {data.automation.lastRun.branch}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('automationEmpty')}
                  </p>
                )}
              </Card>

              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    <Bug className="w-4 h-4 text-rose-500" />
                    <span>
                      {t('dashboardRecentIssues')} ({data.issues.totalLinkedIssues})
                    </span>
                  </h2>
                </div>

                {data.issues.recentIssues.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dashboardNoIssues')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {data.issues.recentIssues.map((iss) => (
                      <div
                        key={iss.id}
                        className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="uppercase text-[10px] font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                            {iss.provider}
                          </span>
                          {iss.externalUrl ? (
                            <a
                              href={iss.externalUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-700 dark:text-indigo-300 hover:underline shrink-0"
                            >
                              <span>{iss.externalKey}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 shrink-0">
                              {iss.externalKey}
                            </span>
                          )}
                          {iss.cachedTitle && (
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {iss.cachedTitle}
                            </span>
                          )}
                        </div>
                        {iss.cachedStatus && (
                          <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] text-slate-700 dark:text-slate-300 shrink-0">
                            {iss.cachedStatus}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
