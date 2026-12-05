import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Image as ImageIcon,
  RefreshCw,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../api';
import { CiConnectModal } from '../components/CiConnectModal';
import { ItemDetailSheet } from '../components/ItemDetailSheet';
import { Button, Card, Input } from '../components/ui';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type AutomationAnalyticsResponse,
  type AutomationResultStatus,
  type AutomationRunDetail,
  type AutomationRunStatus,
  type AutomationRunSummary,
  type CiProvider,
  type Project,
  type ProjectGithubConfigSummary,
  type PublicUser,
  type TestItemDetail,
} from '../types';

interface AutomationPageProps {
  projectId: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

const RUN_STATUS_BADGE: Record<AutomationRunStatus, string> = {
  passed: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  failed: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
  running: 'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  queued: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  canceled: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  timed_out: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
};

const RESULT_STATUS_BADGE: Record<AutomationResultStatus, string> = {
  passed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  failed: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
  flaky: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  skipped: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
  timed_out: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  interrupted: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const CI_LABELS: Record<CiProvider, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  jenkins: 'Jenkins',
  generic: 'CI',
};

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m ${s}s`;
}

export function AutomationPage({ projectId, user, onNavigate }: AutomationPageProps) {
  const { t, lang, formatError } = useI18n();
  const [project, setProject] = useState<Project | null>(null);
  const [runs, setRuns] = useState<AutomationRunSummary[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [selectedRun, setSelectedRun] = useState<AutomationRunDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<AutomationAnalyticsResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [providerFilter, setProviderFilter] = useState('');
  const [resultFilter, setResultFilter] = useState<'all' | 'failed' | 'unmatched'>('all');
  const [expandedTraces, setExpandedTraces] = useState<Set<string>>(new Set());

  const [mobileShowDetail, setMobileShowDetail] = useState(false);
  const [previewItem, setPreviewItem] = useState<TestItemDetail | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<{ url: string; name: string } | null>(null);
  const [githubConfig, setGithubConfig] = useState<ProjectGithubConfigSummary | null>(null);
  const [ciModalOpen, setCiModalOpen] = useState(false);
  const [githubSyncing, setGithubSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const canManageIntegrations = can(user.role, 'integrations.manage');
  const canWriteRuns = can(user.role, 'runs.write');

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, runsRes, analyticsRes, ghRes] = await Promise.all([
        api.getProject(projectId),
        api.listAutomationRuns(projectId, {
          branch: branchFilter.trim() || undefined,
          status: statusFilter || undefined,
          ciProvider: providerFilter || undefined,
          limit: 50,
        }),
        api.getAutomationAnalytics(projectId, {
          branch: branchFilter.trim() || undefined,
          limit: 20,
        }),
        api.getGithubSyncConfig(projectId).catch(() => ({ config: null })),
      ]);
      setProject(projRes.project);
      setRuns(runsRes.runs);
      setAnalytics(analyticsRes);
      setGithubConfig(ghRes.config);
      setSelectedRunId((prev) => {
        if (prev && runsRes.runs.some((r) => r.id === prev)) return prev;
        return runsRes.runs[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, [projectId, branchFilter, statusFilter, providerFilter, formatError]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  useEffect(() => {
    if (!selectedRunId) {
      setSelectedRun(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    api
      .getAutomationRun(selectedRunId)
      .then((res) => {
        if (!cancelled) {
          setSelectedRun(res.run);
          setExpandedTraces(new Set());
        }
      })
      .catch((err) => {
        if (!cancelled) setError(formatError(err));
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRunId, formatError]);

  const toggleTrace = (resultId: string) => {
    setExpandedTraces((prev) => {
      const next = new Set(prev);
      if (next.has(resultId)) next.delete(resultId);
      else next.add(resultId);
      return next;
    });
  };

  const openLinkedCase = async (testItemId: string) => {
    try {
      const res = await api.getItem(testItemId);
      setPreviewItem(res.item);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const filteredResults = (selectedRun?.results ?? []).filter((r) => {
    if (resultFilter === 'failed') {
      return r.status === 'failed' || r.status === 'timed_out' || r.status === 'interrupted';
    }
    if (resultFilter === 'unmatched') {
      return !r.testItemId;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-mono text-xs font-semibold shrink-0">
            {project?.key ?? '...'}
          </span>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100 truncate">
            {project?.name ?? t('loading')} — {t('navAutomation')}
          </h1>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/repository`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {t('repository')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/runs`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {t('testRuns')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/automation`)}
            className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-xs font-semibold cursor-pointer"
          >
            {t('navAutomation')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/dashboard`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            {t('navDashboard')}
          </button>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-3 flex flex-wrap items-center gap-2">
        <Input
          type="text"
          uiSize="sm"
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          placeholder={t('automationBranchPlaceholder')}
          className="flex-1 min-w-[160px] text-xs"
        />
        <AppSelect
          size="sm"
          value={statusFilter}
          onValueChange={setStatusFilter}
          options={[
            { value: '', label: t('automationAllStatuses') },
            { value: 'passed', label: t('automationPassed') },
            { value: 'failed', label: t('automationFailed') },
          ]}
          className="w-full sm:w-44"
        />
        <AppSelect
          size="sm"
          value={providerFilter}
          onValueChange={setProviderFilter}
          options={[
            { value: '', label: t('automationAllProviders') },
            { value: 'github', label: 'GitHub' },
            { value: 'gitlab', label: 'GitLab' },
            { value: 'jenkins', label: 'Jenkins' },
            { value: 'generic', label: 'Generic CI' },
          ]}
          className="w-full sm:w-44"
        />
        <Button
          type="button"
          variant="secondary"
          size="xs"
          onClick={() => void loadRuns()}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'ru' ? 'Обновить' : 'Refresh'}</span>
        </Button>
        {canWriteRuns && githubConfig && (
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={githubSyncing}
            onClick={async () => {
              setGithubSyncing(true);
              setError(null);
              setSyncMessage(null);
              try {
                const res = await api.syncGithubActions(projectId, { limit: 5 });
                setSyncMessage(`${t('ciGithubSyncResult')}: ${res.message}`);
                await loadRuns();
              } catch (err) {
                setError(formatError(err));
              } finally {
                setGithubSyncing(false);
              }
            }}
          >
            <GitBranch className={`w-3.5 h-3.5 ${githubSyncing ? 'animate-pulse' : ''}`} />
            <span>{githubSyncing ? '...' : t('ciGithubSyncNowBtn')}</span>
          </Button>
        )}
        {canWriteRuns && (
          <Button
            type="button"
            variant="primary"
            size="xs"
            onClick={() => setCiModalOpen(true)}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{t('ciConnectBtn')}</span>
          </Button>
        )}
      </Card>

      {syncMessage && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs">
          {syncMessage}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
          {error}
        </div>
      )}

      {!loading && analytics && analytics.summary.totalRuns > 0 && (
        <div className="space-y-3">
          {/* KPI Summary */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('automationKpiRuns')}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {analytics.summary.totalRuns}
              </div>
            </Card>
            <Card className="p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('automationKpiPassRate')}
              </div>
              <div
                className={`text-xl font-bold mt-0.5 ${
                  analytics.summary.avgPassRatePct >= 90
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : analytics.summary.avgPassRatePct >= 70
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {analytics.summary.avgPassRatePct}%
              </div>
            </Card>
            <Card className="p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('automationKpiAvgDuration')}
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatDuration(analytics.summary.avgDurationMs)}
              </div>
            </Card>
            <Card className="p-3">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {t('automationKpiFlaky')}
              </div>
              <div
                className={`text-xl font-bold mt-0.5 ${
                  analytics.summary.flakyTestsCount > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {analytics.summary.flakyTestsCount}
              </div>
            </Card>
          </div>

          {/* Trend + Flaky */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <Card className={`p-3.5 space-y-2 ${analytics.flakyTests.length > 0 ? 'lg:col-span-6' : 'lg:col-span-12'}`}>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <BarChart3 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{t('automationTrendTitle')}</span>
              </div>
              <div className="h-20 flex items-end gap-1.5 pt-2">
                {analytics.trend.map((pt) => {
                  const isSel = pt.runId === selectedRunId;
                  const barColor =
                    pt.passRatePct >= 90
                      ? 'bg-emerald-500 dark:bg-emerald-400'
                      : pt.passRatePct >= 70
                        ? 'bg-amber-400 dark:bg-amber-400'
                        : 'bg-rose-500 dark:bg-rose-400';
                  return (
                    <button
                      key={pt.runId}
                      type="button"
                      title={`${pt.title}${pt.branch ? ` (${pt.branch})` : ''} — ${pt.passRatePct}% (${pt.passedCount}/${pt.totalCount}) · ${formatDuration(pt.durationMs)}`}
                      onClick={() => {
                        setSelectedRunId(pt.runId);
                        setMobileShowDetail(true);
                      }}
                      className={`flex-1 min-w-[10px] max-w-[36px] h-full flex flex-col justify-end items-center group cursor-pointer rounded-t ${
                        isSel ? 'ring-2 ring-indigo-500 ring-offset-1 dark:ring-offset-slate-900' : ''
                      }`}
                    >
                      <div
                        className={`w-full rounded-t transition-opacity group-hover:opacity-85 ${barColor}`}
                        style={{ height: `${Math.max(12, pt.passRatePct)}%` }}
                      />
                    </button>
                  );
                })}
              </div>
            </Card>

            {analytics.flakyTests.length > 0 && (
              <Card className="lg:col-span-6 p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  <span>{t('automationFlakyTitle')}</span>
                </div>
                <div className="max-h-24 overflow-y-auto space-y-1.5 pr-1">
                  {analytics.flakyTests.map((ft) => (
                    <div
                      key={ft.key}
                      className="flex items-center justify-between gap-2 text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {ft.testItemId && ft.matchedCode && (
                          <button
                            type="button"
                            onClick={() => void openLinkedCase(ft.testItemId!)}
                            className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 font-mono text-[11px] font-semibold hover:bg-indigo-200 dark:hover:bg-indigo-500/30 cursor-pointer shrink-0"
                          >
                            {ft.matchedCode}
                          </button>
                        )}
                        <span className="truncate text-slate-800 dark:text-slate-200 font-medium">
                          {ft.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ft.flipCount} {t('automationFlakyFlips')}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                          {ft.flakinessScore}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          {t('loading')}
        </Card>
      ) : runs.length === 0 ? (
        <Card className="p-8 text-center space-y-3">
          <Activity className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-300">{t('automationEmpty')}</p>
          {canWriteRuns && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setCiModalOpen(true)}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{t('ciConnectBtn')}</span>
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: CI Runs Feed */}
          <div
            className={`lg:col-span-5 space-y-2 ${
              mobileShowDetail ? 'hidden lg:block' : 'block'
            }`}
          >
            {runs.map((r) => {
              const isSelected = r.id === selectedRunId;
              const passPct =
                r.totalCount > 0 ? Math.round((r.passedCount / r.totalCount) * 100) : 0;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    setSelectedRunId(r.id);
                    setMobileShowDetail(true);
                  }}
                  className={`w-full text-left p-3.5 rounded-xl border transition cursor-pointer space-y-2 ${
                    isSelected
                      ? 'bg-indigo-50/60 dark:bg-indigo-500/15 border-indigo-400 dark:border-indigo-500 shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          RUN_STATUS_BADGE[r.status]
                        }`}
                      >
                        {r.status === 'passed' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        <span>{r.status === 'passed' ? t('automationPassed') : t('automationFailed')}</span>
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium">
                        {CI_LABELS[r.ciProvider]}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                      {new Date(r.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{r.title}</div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {r.branch && (
                      <span className="inline-flex items-center gap-1">
                        <GitBranch className="w-3 h-3" />
                        <span>{r.branch}</span>
                      </span>
                    )}
                    {r.commitSha && (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitCommitHorizontal className="w-3 h-3" />
                        <span>{r.commitSha.slice(0, 7)}</span>
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{formatDuration(r.durationMs)}</span>
                    </span>
                  </div>

                  {/* Pass rate bar */}
                  <div className="space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                      {r.passedCount > 0 && (
                        <div
                          className="bg-emerald-500 h-full"
                          style={{ width: `${(r.passedCount / Math.max(1, r.totalCount)) * 100}%` }}
                        />
                      )}
                      {r.flakyCount > 0 && (
                        <div
                          className="bg-amber-400 h-full"
                          style={{ width: `${(r.flakyCount / Math.max(1, r.totalCount)) * 100}%` }}
                        />
                      )}
                      {r.failedCount > 0 && (
                        <div
                          className="bg-rose-500 h-full"
                          style={{ width: `${(r.failedCount / Math.max(1, r.totalCount)) * 100}%` }}
                        />
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                      <span>
                        {passPct}% ({r.passedCount}/{r.totalCount})
                        {r.failedCount > 0 ? ` · ${r.failedCount} ${t('automationFailed').toLowerCase()}` : ''}
                        {r.flakyCount > 0 ? ` · ${r.flakyCount} flaky` : ''}
                      </span>
                      <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                        {t('automationMatched')}: {r.matchedCount}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Run Detail */}
          <Card
            className={`lg:col-span-7 p-4 space-y-4 ${
              mobileShowDetail ? 'block' : 'hidden lg:block'
            }`}
          >
            {mobileShowDetail && (
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="lg:hidden inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t('navAutomation')}</span>
              </button>
            )}

            {detailLoading || !selectedRun ? (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">{t('loading')}</div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 break-words">
                      {selectedRun.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium">
                        {CI_LABELS[selectedRun.ciProvider]}
                      </span>
                      {selectedRun.branch && (
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="w-3.5 h-3.5" />
                          <span>{selectedRun.branch}</span>
                        </span>
                      )}
                      {selectedRun.commitSha && (
                        <span className="font-mono">{selectedRun.commitSha.slice(0, 7)}</span>
                      )}
                      <span>{formatDuration(selectedRun.durationMs)}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedRun.linkedRunId && (
                      <Button
                        type="button"
                        variant="secondary"
                        size="xs"
                        onClick={() => onNavigate(`/runs/${selectedRun.linkedRunId}`)}
                      >
                        <span>{t('automationOpenLinkedRun')}</span>
                      </Button>
                    )}
                    {selectedRun.buildUrl && (
                      <a
                        href={selectedRun.buildUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 shrink-0"
                      >
                        <span>{t('automationOpenBuild')}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Result filter pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['all', 'failed', 'unmatched'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setResultFilter(f)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                        resultFilter === f
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {f === 'all'
                        ? `${t('automationFilterAll')} (${selectedRun.results.length})`
                        : f === 'failed'
                          ? `${t('automationFilterFailed')} (${selectedRun.failedCount})`
                          : t('automationFilterUnmatched')}
                    </button>
                  ))}
                </div>

                {/* Results list */}
                {filteredResults.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">{t('automationNoResults')}</p>
                ) : (
                  <div className="space-y-2">
                    {filteredResults.map((res) => {
                      const hasTrace = Boolean(res.errorMessage || res.stackTrace);
                      const isTraceOpen = expandedTraces.has(res.id);
                      return (
                        <div
                          key={res.id}
                          className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    RESULT_STATUS_BADGE[res.status]
                                  }`}
                                >
                                  {res.status}
                                </span>
                                {res.testItemId && res.matchedCode ? (
                                  <button
                                    type="button"
                                    onClick={() => void openLinkedCase(res.testItemId!)}
                                    className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300 font-mono text-[11px] font-semibold hover:bg-indigo-200 dark:hover:bg-indigo-500/30 cursor-pointer"
                                  >
                                    {res.matchedCode}
                                  </button>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[11px]">
                                    {t('automationUnmatched')}
                                  </span>
                                )}
                                {res.projectName && (
                                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                    [{res.projectName}]
                                  </span>
                                )}
                                {res.retryCount > 0 && (
                                  <span className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                                    {t('automationRetries')}: {res.retryCount}
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                                {res.title}
                              </div>
                              {res.filePath && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                                  {res.filePath}
                                </div>
                              )}
                            </div>
                            <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">
                              {formatDuration(res.durationMs)}
                            </span>
                          </div>

                          {hasTrace && (
                            <div>
                              <button
                                type="button"
                                onClick={() => toggleTrace(res.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300 cursor-pointer"
                              >
                                {isTraceOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                <span>{t('automationStackTrace')}</span>
                              </button>
                              {isTraceOpen && (
                                <pre className="mt-1.5 p-2.5 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-800 text-rose-200 font-mono text-[11px] overflow-x-auto max-h-60 overflow-y-auto whitespace-pre-wrap break-words">
                                  {[res.errorMessage, res.stackTrace].filter(Boolean).join('\n\n')}
                                </pre>
                              )}
                            </div>
                          )}

                          {res.attachments.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
                                <ImageIcon className="w-3 h-3" />
                                <span>{t('automationScreenshots')}</span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {res.attachments.map((att) => {
                                  const url = api.automationAttachmentUrl(att.id);
                                  return (
                                    <button
                                      key={att.id}
                                      type="button"
                                      onClick={() => setLightboxUrl({ url, name: att.fileName })}
                                      className="group relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 cursor-pointer"
                                    >
                                      <img
                                        src={url}
                                        alt={att.fileName}
                                        className="h-20 w-32 object-cover"
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}

      <ItemDetailSheet
        item={previewItem}
        suites={[]}
        canWrite={false}
        onClose={() => setPreviewItem(null)}
        onEdit={() => setPreviewItem(null)}
      />

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 dark:bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl max-h-[90vh] overflow-auto p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                {lightboxUrl.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={lightboxUrl.url} alt={lightboxUrl.name} className="max-w-full rounded" />
          </div>
        </div>
      )}

      <CiConnectModal
        open={ciModalOpen}
        onOpenChange={setCiModalOpen}
        projectId={projectId}
        projectKey={project?.key ?? 'PROJ'}
        canManageIntegrations={canManageIntegrations}
        initialGithubConfig={githubConfig}
        onSynced={loadRuns}
      />
    </div>
  );
}
