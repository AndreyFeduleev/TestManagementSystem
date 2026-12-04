import React, { useCallback, useEffect, useState } from 'react';
import { Bug, Play, Plus, RotateCw, Search, Trash2, X } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type Project,
  type ProjectIntegration,
  type PublicUser,
  type RemoteIssueSummary,
  type Suite,
  type TestItemSummary,
  type TestRun,
} from '../types';

interface RunsPageProps {
  projectId: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

export function RunsPage({ projectId, user, onNavigate }: RunsPageProps) {
  const { t, formatError } = useI18n();
  const [project, setProject] = useState<Project | null>(null);
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [suites, setSuites] = useState<Suite[]>([]);
  const [projectItems, setProjectItems] = useState<TestItemSummary[]>([]);
  const [integrations, setIntegrations] = useState<ProjectIntegration[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [environment, setEnvironment] = useState('');
  const [scopeMode, setScopeMode] = useState<'all' | 'suites' | 'manual'>('all');
  const [selectedSuites, setSelectedSuites] = useState<string[]>([]);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [manualSearch, setManualSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmRun, setConfirmRun] = useState<TestRun | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [retestOpen, setRetestOpen] = useState(false);
  const [retestIntId, setRetestIntId] = useState('');
  const [retestQuery, setRetestQuery] = useState('');
  const [retestSearching, setRetestSearching] = useState(false);
  const [retestResults, setRetestResults] = useState<RemoteIssueSummary[] | null>(null);
  const [retestSelectedKeys, setRetestSelectedKeys] = useState<string[]>([]);
  const [retestTitle, setRetestTitle] = useState('');
  const [retestEnv, setRetestEnv] = useState('');
  const [retestCreating, setRetestCreating] = useState(false);
  const [retestError, setRetestError] = useState<string | null>(null);

  const canWrite = can(user.role, 'runs.write');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, rRes, sRes, iRes, itemsRes] = await Promise.all([
        api.getProject(projectId),
        api.listRuns(projectId),
        api.listSuites(projectId),
        api.listIntegrations(projectId),
        api.listItems(projectId, { deleted: false }),
      ]);
      setProject(pRes.project);
      setRuns(rRes.runs);
      setSuites(sRes.suites);
      setProjectItems(itemsRes.items);
      const enabledInts = iRes.integrations.filter((i) => i.isEnabled);
      setIntegrations(enabledInts);
      if (enabledInts[0] && !retestIntId) {
        setRetestIntId(enabledInts[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [projectId, retestIntId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (scopeMode === 'manual' && selectedItemIds.length === 0) {
      setError(t('runManualRequiredError'));
      return;
    }
    try {
      const res = await api.createRun(projectId, {
        title: title.trim(),
        environment: environment.trim() || null,
        ...(scopeMode === 'manual'
          ? { itemIds: selectedItemIds }
          : scopeMode === 'suites' && selectedSuites.length > 0
            ? { suiteIds: selectedSuites }
            : { includeAllActive: true }),
      });
      onNavigate(`/runs/${res.run.id}`);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const defaultQueryForIntegration = (intItem?: ProjectIntegration) => {
    if (!intItem) return '';
    const key = intItem.defaultProjectKey || '';
    if (intItem.provider === 'youtrack') {
      return key ? `project: {${key}} State: Fixed` : 'State: Fixed';
    }
    return key ? `project = "${key}" ORDER BY updated DESC` : 'ORDER BY updated DESC';
  };

  const openRetestModal = () => {
    const first = integrations[0];
    if (first) {
      setRetestIntId(first.id);
      setRetestQuery(defaultQueryForIntegration(first));
    }
    setRetestTitle(`Retest ${new Date().toLocaleDateString()}`);
    setRetestEnv('');
    setRetestResults(null);
    setRetestSelectedKeys([]);
    setRetestError(null);
    setRetestOpen(true);
  };

  const handleRetestSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!retestIntId) return;
    setRetestSearching(true);
    setRetestError(null);
    try {
      const res = await api.searchRemoteIssues(projectId, {
        integrationId: retestIntId,
        query: retestQuery,
        limit: 25,
      });
      setRetestResults(res.issues);
      setRetestSelectedKeys(res.issues.map((i) => i.key));
    } catch (err) {
      setRetestError(formatError(err));
    } finally {
      setRetestSearching(false);
    }
  };

  const handleCreateRetestRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retestIntId || retestSelectedKeys.length === 0) return;
    setRetestCreating(true);
    setRetestError(null);
    try {
      const res = await api.createRetestRun(projectId, {
        title: retestTitle.trim(),
        environment: retestEnv.trim() || null,
        integrationId: retestIntId,
        issueKeys: retestSelectedKeys,
      });
      setRetestOpen(false);
      onNavigate(`/runs/${res.run.id}`);
    } catch (err) {
      setRetestError(formatError(err));
    } finally {
      setRetestCreating(false);
    }
  };

  const handleDelete = async (runId: string) => {
    setDeleting(true);
    try {
      await api.deleteRun(runId);
      setConfirmRun(null);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const toggleSuite = (id: string) => {
    setSelectedSuites((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-slate-500">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-indigo-600 cursor-pointer"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <button
          type="button"
          onClick={() => onNavigate(`/projects/${projectId}/repository`)}
          className="hover:text-indigo-600 cursor-pointer truncate"
        >
          {project?.name ?? '...'}
        </button>
        <span>/</span>
        <span className="font-medium text-slate-700">{t('testRuns')}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-xs font-semibold">
            {project?.key ?? '...'}
          </span>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">
            {project?.name} — {t('testRuns')}
          </h1>
        </div>

        <div className="flex items-center gap-2">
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
            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer"
          >
            {t('testRuns')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/automation`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
          >
            {t('navAutomation')}
          </button>
          {canWrite && integrations.length > 0 && (
            <button
              type="button"
              onClick={openRetestModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-medium hover:bg-amber-100 cursor-pointer"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>{t('retestFromTracker')}</span>
            </button>
          )}
          {canWrite && !showCreate && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('newRun')}</span>
            </button>
          )}
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
        >
          {error && (
            <div className="p-2.5 rounded bg-rose-50 text-rose-700 text-xs">{error}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('runTitle')} *
              </label>
              <input
                type="text"
                required
                placeholder={t('runTitlePlaceholder')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('environment')}
              </label>
              <input
                type="text"
                placeholder={t('environmentPlaceholder')}
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
              {(['all', 'suites', 'manual'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScopeMode(m)}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    scopeMode === m
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t(
                    m === 'all'
                      ? 'runScopeModeAll'
                      : m === 'suites'
                        ? 'runScopeModeSuites'
                        : 'runScopeModeManual',
                  )}
                </button>
              ))}
            </div>

            {scopeMode === 'suites' && suites.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-xs font-medium text-slate-600">
                  {selectedSuites.length === 0 ? t('runScopeAll') : t('runScopeSuites')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suites.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSuite(s.id)}
                      className={`px-2.5 py-1 rounded-full text-xs border cursor-pointer ${
                        selectedSuites.includes(s.id)
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {scopeMode === 'manual' && (
              <div className="border border-slate-200 rounded-lg p-3 space-y-2.5 bg-slate-50/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <input
                    type="text"
                    value={manualSearch}
                    onChange={(e) => setManualSearch(e.target.value)}
                    placeholder={t('runManualSearchPlaceholder')}
                    className="flex-1 min-w-48 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                  />
                  <span className="text-xs font-semibold text-indigo-700">
                    {t('runManualSelectedCount')}: {selectedItemIds.length}
                  </span>
                </div>
                <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                  {(() => {
                    const q = manualSearch.trim().toLowerCase();
                    const filtered = q
                      ? projectItems.filter(
                          (it) =>
                            it.title.toLowerCase().includes(q) ||
                            it.code.toLowerCase().includes(q),
                        )
                      : projectItems;
                    const suiteTitleById = new Map(suites.map((s) => [s.id, s.title]));
                    const groups = new Map<string, TestItemSummary[]>();
                    for (const it of filtered) {
                      const label = it.suiteId
                        ? (suiteTitleById.get(it.suiteId) ?? t('rootItems'))
                        : t('rootItems');
                      const list = groups.get(label) ?? [];
                      list.push(it);
                      groups.set(label, list);
                    }
                    return Array.from(groups.entries()).map(([groupName, groupItems]) => {
                      const allChecked = groupItems.every((gi) =>
                        selectedItemIds.includes(gi.id),
                      );
                      return (
                        <div
                          key={groupName}
                          className="bg-white border border-slate-200 rounded-lg overflow-hidden"
                        >
                          <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700">
                              {groupName} ({groupItems.length})
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const ids = groupItems.map((gi) => gi.id);
                                setSelectedItemIds((prev) =>
                                  allChecked
                                    ? prev.filter((id) => !ids.includes(id))
                                    : Array.from(new Set([...prev, ...ids])),
                                );
                              }}
                              className="text-indigo-600 hover:underline font-medium cursor-pointer"
                            >
                              {t('runManualSelectSuiteAll')}
                            </button>
                          </div>
                          <div className="divide-y divide-slate-100">
                            {groupItems.map((it) => {
                              const checked = selectedItemIds.includes(it.id);
                              return (
                                <label
                                  key={it.id}
                                  className="flex items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-slate-50 cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setSelectedItemIds((prev) =>
                                        checked
                                          ? prev.filter((id) => id !== it.id)
                                          : [...prev, it.id],
                                      )
                                    }
                                  />
                                  <span className="font-mono text-[11px] text-indigo-700 font-semibold shrink-0">
                                    {it.code}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] shrink-0">
                                    {it.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}
                                  </span>
                                  <span className="truncate text-slate-800">{it.title}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-medium cursor-pointer"
            >
              {t('create')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">{t('loading')}</div>
      ) : runs.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 text-center space-y-3">
          <h2 className="text-base font-semibold text-slate-900">{t('runsEmptyTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
            {t('runsEmptyHint')}
          </p>
          {canWrite && integrations.length > 0 && (
            <button
              type="button"
              onClick={openRetestModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-medium hover:bg-amber-100 cursor-pointer"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>{t('retestFromTracker')}</span>
            </button>
          )}
          {canWrite && !showCreate && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('newRun')}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {runs.map((r) => {
            const total = Math.max(r.stats.total, 1);
            return (
              <div
                key={r.id}
                className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-indigo-300"
              >
                <div
                  className="space-y-2 flex-1 cursor-pointer"
                  onClick={() => onNavigate(`/runs/${r.id}`)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        r.status === 'open'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {r.status === 'open' ? t('open') : t('closed')}
                    </span>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                      {r.title}
                    </h2>
                    {r.environment && (
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {r.environment}
                      </span>
                    )}
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden flex">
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
                    <div
                      className="bg-slate-400"
                      style={{ width: `${(r.stats.skipped / total) * 100}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-500">
                    <span>
                      {t('statTotal')}: {r.stats.total}
                    </span>
                    <span className="text-emerald-700">
                      {t('statPassed')}: {r.stats.passed}
                    </span>
                    <span className="text-rose-700">
                      {t('statFailed')}: {r.stats.failed}
                    </span>
                    <span className="text-amber-700">
                      {t('statBlocked')}: {r.stats.blocked}
                    </span>
                    <span>
                      {t('statUntested')}: {r.stats.untested}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {canWrite && (r.stats.failed > 0 || r.stats.blocked > 0) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await api.rerunFailed(r.id);
                          onNavigate(`/runs/${res.run.id}`);
                        } catch (err) {
                          setError(formatError(err));
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-medium hover:bg-amber-100 cursor-pointer flex items-center gap-1"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{t('rerunFailed')}</span>
                    </button>
                  )}
                  <a
                    href={api.runReportHtmlUrl(r.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50"
                  >
                    {t('htmlReport')}
                  </a>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/runs/${r.id}`)}
                    className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{t('openRunner')}</span>
                  </button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setConfirmRun(r)}
                      title={t('delete')}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmModal
        open={confirmRun !== null}
        title={t('confirmDeleteTitle')}
        message={confirmRun ? `${confirmRun.title}: ${t('confirmDeleteRun')}` : ''}
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        loading={deleting}
        onCancel={() => setConfirmRun(null)}
        onConfirm={() => {
          if (confirmRun) void handleDelete(confirmRun.id);
        }}
      />

      {retestOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">{t('retestModalTitle')}</h2>
              <button
                type="button"
                onClick={() => setRetestOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {retestError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {retestError}
                </div>
              )}

              <form onSubmit={handleRetestSearch} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t('integrationProvider')}
                    </label>
                    <AppSelect
                      value={retestIntId}
                      onValueChange={(nextId) => {
                        setRetestIntId(nextId);
                        const found = integrations.find((i) => i.id === nextId);
                        setRetestQuery(defaultQueryForIntegration(found));
                        setRetestResults(null);
                      }}
                      options={integrations.map((i) => ({
                        value: i.id,
                        label: `${i.name} (${i.provider})`,
                      }))}
                      className="w-full"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t('retestSearchQuery')}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={retestQuery}
                        onChange={(e) => setRetestQuery(e.target.value)}
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                      />
                      <button
                        type="submit"
                        disabled={retestSearching}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 text-white text-xs font-medium hover:bg-slate-900 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5 shrink-0"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>{retestSearching ? '...' : t('retestSearchBtn')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </form>

              {retestResults !== null && (
                <form onSubmit={handleCreateRetestRun} className="space-y-3 pt-2 border-t border-slate-200">
                  {retestResults.length === 0 ? (
                    <div className="text-xs text-slate-500 py-4 text-center">
                      {t('retestNoResults')}
                    </div>
                  ) : (
                    <>
                      <div className="text-xs font-medium text-slate-700">
                        {t('retestSelectedCount')}: {retestSelectedKeys.length} / {retestResults.length}
                      </div>
                      <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                        {retestResults.map((issue) => {
                          const checked = retestSelectedKeys.includes(issue.key);
                          return (
                            <label
                              key={issue.key}
                              className="flex items-center gap-2.5 p-2.5 text-xs hover:bg-slate-50 cursor-pointer"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setRetestSelectedKeys((prev) =>
                                    checked
                                      ? prev.filter((k) => k !== issue.key)
                                      : [...prev, issue.key],
                                  )
                                }
                              />
                              <span className="font-mono font-semibold text-indigo-700 shrink-0">
                                {issue.key}
                              </span>
                              <span className="text-slate-800 truncate flex-1">{issue.title}</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">
                                {issue.status}
                              </span>
                            </label>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {t('runTitle')} *
                          </label>
                          <input
                            type="text"
                            required
                            value={retestTitle}
                            onChange={(e) => setRetestTitle(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {t('environment')}
                          </label>
                          <input
                            type="text"
                            placeholder={t('environmentPlaceholder')}
                            value={retestEnv}
                            onChange={(e) => setRetestEnv(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setRetestOpen(false)}
                          className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {t('cancel')}
                        </button>
                        <button
                          type="submit"
                          disabled={retestCreating || retestSelectedKeys.length === 0}
                          className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                        >
                          {retestCreating ? '...' : t('retestCreateRunBtn')}
                        </button>
                      </div>
                    </>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
