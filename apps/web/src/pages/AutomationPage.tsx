import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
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
import { ItemDetailSheet } from '../components/ItemDetailSheet';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type AutomationResultStatus,
  type AutomationRunDetail,
  type AutomationRunStatus,
  type AutomationRunSummary,
  type CiProvider,
  type Project,
  type PublicUser,
  type TestItemDetail,
} from '../types';

interface AutomationPageProps {
  projectId: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

const RUN_STATUS_BADGE: Record<AutomationRunStatus, string> = {
  passed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  failed: 'bg-rose-100 text-rose-800 border-rose-200',
  running: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  queued: 'bg-slate-100 text-slate-700 border-slate-200',
  canceled: 'bg-slate-100 text-slate-600 border-slate-200',
  timed_out: 'bg-amber-100 text-amber-800 border-amber-200',
};

const RESULT_STATUS_BADGE: Record<AutomationResultStatus, string> = {
  passed: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-rose-100 text-rose-800',
  flaky: 'bg-amber-100 text-amber-800',
  skipped: 'bg-slate-100 text-slate-600',
  timed_out: 'bg-amber-100 text-amber-800',
  interrupted: 'bg-slate-100 text-slate-700',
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

  const canManageIntegrations = can(user.role, 'integrations.manage');

  const loadRuns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projRes, runsRes] = await Promise.all([
        api.getProject(projectId),
        api.listAutomationRuns(projectId, {
          branch: branchFilter.trim() || undefined,
          status: statusFilter || undefined,
          ciProvider: providerFilter || undefined,
          limit: 50,
        }),
      ]);
      setProject(projRes.project);
      setRuns(runsRes.runs);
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
          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 font-mono text-xs font-semibold shrink-0">
            {project?.key ?? '...'}
          </span>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
            {project?.name ?? t('loading')} — {t('navAutomation')}
          </h1>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/repository`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
          >
            {t('repository')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/runs`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
          >
            {t('testRuns')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/automation`)}
            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer"
          >
            {t('navAutomation')}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          placeholder={t('automationBranchPlaceholder')}
          className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs flex-1 min-w-[160px]"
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
          className="w-36"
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
          className="w-36"
        />
        <button
          type="button"
          onClick={() => void loadRuns()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>{lang === 'ru' ? 'Обновить' : 'Refresh'}</span>
        </button>
        {canManageIntegrations && (
          <button
            type="button"
            onClick={() => onNavigate('/settings')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-medium hover:bg-indigo-100 cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>{t('automationSetupHint')}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          {t('loading')}
        </div>
      ) : runs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
          <Activity className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm text-slate-600">{t('automationEmpty')}</p>
          {canManageIntegrations && (
            <button
              type="button"
              onClick={() => onNavigate('/settings')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{t('automationSetupHint')}</span>
            </button>
          )}
        </div>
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
                      ? 'bg-indigo-50/60 border-indigo-400 shadow-xs'
                      : 'bg-white border-slate-200 hover:border-slate-300'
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
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                        {CI_LABELS[r.ciProvider]}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 shrink-0">
                      {new Date(r.createdAt).toLocaleString()}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 truncate">{r.title}</div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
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
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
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
                    <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-600">
                      <span>
                        {passPct}% ({r.passedCount}/{r.totalCount})
                        {r.failedCount > 0 ? ` · ${r.failedCount} ${t('automationFailed').toLowerCase()}` : ''}
                        {r.flakyCount > 0 ? ` · ${r.flakyCount} flaky` : ''}
                      </span>
                      <span className="text-indigo-600 font-medium">
                        {t('automationMatched')}: {r.matchedCount}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Run Detail */}
          <div
            className={`lg:col-span-7 bg-white rounded-xl border border-slate-200 p-4 space-y-4 ${
              mobileShowDetail ? 'block' : 'hidden lg:block'
            }`}
          >
            {mobileShowDetail && (
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="lg:hidden inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t('navAutomation')}</span>
              </button>
            )}

            {detailLoading || !selectedRun ? (
              <div className="py-12 text-center text-sm text-slate-500">{t('loading')}</div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="min-w-0 space-y-1">
                    <h2 className="text-base font-bold text-slate-900 break-words">
                      {selectedRun.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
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

                  {selectedRun.buildUrl && (
                    <a
                      href={selectedRun.buildUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-indigo-700 hover:bg-indigo-50 shrink-0"
                    >
                      <span>{t('automationOpenBuild')}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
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
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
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
                  <p className="text-xs text-slate-500 py-6 text-center">{t('automationNoResults')}</p>
                ) : (
                  <div className="space-y-2">
                    {filteredResults.map((res) => {
                      const hasTrace = Boolean(res.errorMessage || res.stackTrace);
                      const isTraceOpen = expandedTraces.has(res.id);
                      return (
                        <div
                          key={res.id}
                          className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2"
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
                                    className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-mono text-[11px] font-semibold hover:bg-indigo-200 cursor-pointer"
                                  >
                                    {res.matchedCode}
                                  </button>
                                ) : (
                                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[11px]">
                                    {t('automationUnmatched')}
                                  </span>
                                )}
                                {res.projectName && (
                                  <span className="text-[11px] text-slate-500">
                                    [{res.projectName}]
                                  </span>
                                )}
                                {res.retryCount > 0 && (
                                  <span className="text-[11px] text-amber-700 font-medium">
                                    {t('automationRetries')}: {res.retryCount}
                                  </span>
                                )}
                              </div>
                              <div className="text-sm font-medium text-slate-900 break-words">
                                {res.title}
                              </div>
                              {res.filePath && (
                                <div className="text-[11px] text-slate-500 font-mono truncate">
                                  {res.filePath}
                                </div>
                              )}
                            </div>
                            <span className="text-xs text-slate-500 shrink-0">
                              {formatDuration(res.durationMs)}
                            </span>
                          </div>

                          {hasTrace && (
                            <div>
                              <button
                                type="button"
                                onClick={() => toggleTrace(res.id)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:text-rose-900 cursor-pointer"
                              >
                                {isTraceOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronRight className="w-3.5 h-3.5" />
                                )}
                                <span>{t('automationStackTrace')}</span>
                              </button>
                              {isTraceOpen && (
                                <pre className="mt-1.5 p-2.5 rounded-lg bg-slate-900 text-rose-200 font-mono text-[11px] overflow-x-auto max-h-60 overflow-y-auto whitespace-pre-wrap break-words">
                                  {[res.errorMessage, res.stackTrace].filter(Boolean).join('\n\n')}
                                </pre>
                              )}
                            </div>
                          )}

                          {res.attachments.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[11px] font-medium text-slate-600 flex items-center gap-1">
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
                                      className="group relative rounded-lg overflow-hidden border border-slate-200 bg-white hover:border-indigo-400 cursor-pointer"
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
          </div>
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
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <div
            className="bg-white rounded-xl max-w-4xl max-h-[90vh] overflow-auto p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 truncate">
                {lightboxUrl.name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxUrl(null)}
                className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={lightboxUrl.url} alt={lightboxUrl.name} className="max-w-full rounded" />
          </div>
        </div>
      )}
    </div>
  );
}
