import React, { useCallback, useEffect, useState } from 'react';
import { Bug, CheckCircle2, GitCompare, Milestone, Play, Plus, RotateCw, Search, Trash2 } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { Button, Card, Dialog, Input } from '../components/ui';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type Project,
  type ProjectIntegration,
  type PublicUser,
  type RemoteIssueSummary,
  type RunComparisonResponse,
  type Suite,
  type TestItemSummary,
  type TestPlanSummary,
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

  const [plans, setPlans] = useState<TestPlanSummary[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('all');
  const [showCreatePlan, setShowCreatePlan] = useState(false);
  const [planTitle, setPlanTitle] = useState('');
  const [planDueDate, setPlanDueDate] = useState('');
  const [planSaving, setPlanSaving] = useState(false);
  const [createRunPlanId, setCreateRunPlanId] = useState<string>('__none__');

  const [compareOpen, setCompareOpen] = useState(false);
  const [compareBaseId, setCompareBaseId] = useState('');
  const [compareTargetId, setCompareTargetId] = useState('');
  const [compareData, setCompareData] = useState<RunComparisonResponse | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [compareOnlyDiffs, setCompareOnlyDiffs] = useState(true);

  const canWrite = can(user.role, 'runs.write');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, rRes, sRes, iRes, itemsRes, plansRes] = await Promise.all([
        api.getProject(projectId),
        api.listRuns(projectId),
        api.listSuites(projectId),
        api.listIntegrations(projectId),
        api.listItems(projectId, { deleted: false }),
        api.listTestPlans(projectId),
      ]);
      setProject(pRes.project);
      setRuns(rRes.runs);
      setSuites(sRes.suites);
      setProjectItems(itemsRes.items);
      setPlans(plansRes.plans);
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

  useEffect(() => {
    if (!compareOpen || !compareBaseId || !compareTargetId || compareBaseId === compareTargetId) {
      setCompareData(null);
      return;
    }
    let active = true;
    setCompareLoading(true);
    setCompareError(null);
    api
      .compareRuns(projectId, compareBaseId, compareTargetId)
      .then((res) => {
        if (active) setCompareData(res);
      })
      .catch((err) => {
        if (active) setCompareError(formatError(err));
      })
      .finally(() => {
        if (active) setCompareLoading(false);
      });
    return () => {
      active = false;
    };
  }, [compareOpen, compareBaseId, compareTargetId, projectId, formatError]);

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planTitle.trim() || planSaving) return;
    setPlanSaving(true);
    try {
      const res = await api.createTestPlan(projectId, {
        title: planTitle.trim(),
        dueDate: planDueDate.trim() || null,
      });
      setPlanTitle('');
      setPlanDueDate('');
      setShowCreatePlan(false);
      setSelectedPlanId(res.plan.id);
      await load();
    } finally {
      setPlanSaving(false);
    }
  };

  const openCompareModal = () => {
    if (runs.length < 2) return;
    setCompareBaseId(runs[1]!.id);
    setCompareTargetId(runs[0]!.id);
    setCompareOnlyDiffs(true);
    setCompareOpen(true);
  };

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
        planId: createRunPlanId === '__none__' ? null : createRunPlanId,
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
      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <button
          type="button"
          onClick={() => onNavigate(`/projects/${projectId}/repository`)}
          className="hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer truncate"
        >
          {project?.name ?? '...'}
        </button>
        <span>/</span>
        <span className="font-medium text-slate-700 dark:text-slate-300">{t('testRuns')}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-mono text-xs font-semibold">
            {project?.key ?? '...'}
          </span>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
            {project?.name} — {t('testRuns')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 text-xs font-semibold cursor-pointer"
          >
            {t('testRuns')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/automation`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
          {runs.length >= 2 && (
            <button
              type="button"
              onClick={openCompareModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>{t('compareRunsBtn')}</span>
            </button>
          )}
          {canWrite && integrations.length > 0 && (
            <button
              type="button"
              onClick={openRetestModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-500/25 cursor-pointer"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>{t('retestFromTracker')}</span>
            </button>
          )}
          {canWrite && !showCreate && (
            <Button
              type="button"
              variant="primary"
              size="xs"
              onClick={() => setShowCreate(true)}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('newRun')}</span>
            </Button>
          )}
        </div>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
        >
          {error && (
            <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">{error}</div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('runTitle')} *
              </label>
              <Input
                type="text"
                required
                placeholder={t('runTitlePlaceholder')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('environment')}
              </label>
              <Input
                type="text"
                placeholder={t('environmentPlaceholder')}
                value={environment}
                onChange={(e) => setEnvironment(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('planLabel')}
              </label>
              <AppSelect
                value={createRunPlanId}
                onValueChange={setCreateRunPlanId}
                className="w-full"
                options={[
                  { value: '__none__', label: t('planNone') },
                  ...plans.map((pl) => ({ value: pl.id, label: pl.title })),
                ]}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-0.5 text-xs font-medium">
              {(['all', 'suites', 'manual'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setScopeMode(m)}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    scopeMode === m
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
                <div className="text-xs font-medium text-slate-600 dark:text-slate-400">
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
                          : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {s.title}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {scopeMode === 'manual' && (
              <div className="border border-slate-200 dark:border-slate-700 rounded-lg p-3 space-y-2.5 bg-slate-50/60 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Input
                    type="text"
                    uiSize="sm"
                    value={manualSearch}
                    onChange={(e) => setManualSearch(e.target.value)}
                    placeholder={t('runManualSearchPlaceholder')}
                    className="flex-1 min-w-48"
                  />
                  <span className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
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
                          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden"
                        >
                          <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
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
                              className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
                            >
                              {t('runManualSelectSuiteAll')}
                            </button>
                          </div>
                          <div className="divide-y divide-slate-100 dark:divide-slate-800">
                            {groupItems.map((it) => {
                              const checked = selectedItemIds.includes(it.id);
                              return (
                                <label
                                  key={it.id}
                                  className="flex items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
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
                                  <span className="font-mono text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold shrink-0">
                                    {it.code}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] shrink-0">
                                    {it.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}
                                  </span>
                                  <span className="truncate text-slate-800 dark:text-slate-200">{it.title}</span>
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
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowCreate(false)}
            >
              {t('cancel')}
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {t('create')}
            </Button>
          </div>
        </form>
      )}

      {!loading && (plans.length > 0 || canWrite) && (
        <Card className="p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Milestone className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('plansTitle')}
              </span>
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() => setShowCreatePlan((v) => !v)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t('planCreate')}
              </button>
            )}
          </div>

          {showCreatePlan && canWrite && (
            <form onSubmit={handleCreatePlan} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end pt-1">
              <div className="sm:col-span-2">
                <Input
                  type="text"
                  required
                  uiSize="sm"
                  placeholder={t('planTitlePlaceholder')}
                  value={planTitle}
                  onChange={(e) => setPlanTitle(e.target.value)}
                />
              </div>
              <div>
                <Input
                  type="date"
                  uiSize="sm"
                  value={planDueDate}
                  onChange={(e) => setPlanDueDate(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <Button type="submit" variant="primary" size="sm" disabled={planSaving}>
                  {t('create')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCreatePlan(false)}
                >
                  {t('cancel')}
                </Button>
              </div>
            </form>
          )}

          {plans.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedPlanId('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                  selectedPlanId === 'all'
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {t('planAll')} ({runs.length})
              </button>
              {plans.map((pl) => {
                const active = selectedPlanId === pl.id;
                return (
                  <div
                    key={pl.id}
                    onClick={() => setSelectedPlanId(active ? 'all' : pl.id)}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                      active
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-400 dark:border-indigo-500 text-indigo-900 dark:text-indigo-200'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span className="font-semibold">{pl.title}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        pl.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {pl.status === 'completed' ? t('planCompleted') : t('planActive')}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {pl.runCount} {t('planRunsCount')} · {pl.passRatePct}%
                    </span>
                    {pl.dueDate && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        {pl.dueDate}
                      </span>
                    )}
                    {canWrite && (
                      <div className="flex items-center gap-1 ml-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          title={pl.status === 'active' ? t('planCompleted') : t('planActive')}
                          onClick={async () => {
                            await api.updateTestPlan(pl.id, {
                              status: pl.status === 'active' ? 'completed' : 'active',
                            });
                            await load();
                          }}
                          className="p-0.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title={t('delete')}
                          onClick={async () => {
                            await api.deleteTestPlan(pl.id);
                            if (selectedPlanId === pl.id) setSelectedPlanId('all');
                            await load();
                          }}
                          className="p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 dark:text-slate-400">{t('loading')}</div>
      ) : runs.length === 0 ? (
        <Card className="p-6 sm:p-8 text-center space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t('runsEmptyTitle')}</h2>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
            {t('runsEmptyHint')}
          </p>
          {runs.length >= 2 && (
            <button
              type="button"
              onClick={openCompareModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span>{t('compareRunsBtn')}</span>
            </button>
          )}
          {canWrite && integrations.length > 0 && (
            <button
              type="button"
              onClick={openRetestModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-500/25 cursor-pointer"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>{t('retestFromTracker')}</span>
            </button>
          )}
          {canWrite && !showCreate && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setShowCreate(true)}
            >
              <Plus className="w-4 h-4" />
              <span>{t('newRun')}</span>
            </Button>
          )}
        </Card>
      ) : (
        <div className="space-y-2.5">
          {(selectedPlanId === 'all' ? runs : runs.filter((r) => r.planId === selectedPlanId)).map((r) => {
            const total = Math.max(r.stats.total, 1);
            const plan = r.planId ? plans.find((pl) => pl.id === r.planId) : undefined;
            return (
              <div
                key={r.id}
                className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-indigo-300 dark:hover:border-indigo-500/60 transition-colors"
              >
                <div
                  className="space-y-2 flex-1 cursor-pointer"
                  onClick={() => onNavigate(`/runs/${r.id}`)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        r.status === 'open'
                          ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {r.status === 'open' ? t('open') : t('closed')}
                    </span>
                    <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">
                      {r.title}
                    </h2>
                    {r.environment && (
                      <span className="text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {r.environment}
                      </span>
                    )}
                    {plan && (
                      <span className="text-xs px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium">
                        {plan.title}
                      </span>
                    )}
                  </div>

                  <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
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

                  <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      {t('statTotal')}: {r.stats.total}
                    </span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {t('statPassed')}: {r.stats.passed}
                    </span>
                    <span className="text-rose-700 dark:text-rose-400">
                      {t('statFailed')}: {r.stats.failed}
                    </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {t('statBlocked')}: {r.stats.blocked}
                    </span>
                    <span>
                      {t('statUntested')}: {r.stats.untested}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                      className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-500/25 cursor-pointer flex items-center gap-1"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>{t('rerunFailed')}</span>
                    </button>
                  )}
                  <a
                    href={api.runReportHtmlUrl(r.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {t('htmlReport')}
                  </a>
                  <Button
                    type="button"
                    variant="primary"
                    size="xs"
                    onClick={() => onNavigate(`/runs/${r.id}`)}
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{t('openRunner')}</span>
                  </Button>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setConfirmRun(r)}
                      title={t('delete')}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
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

      <Dialog
        open={retestOpen}
        onOpenChange={setRetestOpen}
        title={t('retestModalTitle')}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {retestError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
              {retestError}
            </div>
          )}

          <form onSubmit={handleRetestSearch} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('retestSearchQuery')}
                </label>
                <div className="flex gap-2">
                  <Input
                    type="text"
                    value={retestQuery}
                    onChange={(e) => setRetestQuery(e.target.value)}
                    className="flex-1 font-mono"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    disabled={retestSearching}
                    className="shrink-0"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{retestSearching ? '...' : t('retestSearchBtn')}</span>
                  </Button>
                </div>
              </div>
            </div>
          </form>

          {retestResults !== null && (
            <form onSubmit={handleCreateRetestRun} className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              {retestResults.length === 0 ? (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                  {t('retestNoResults')}
                </div>
              ) : (
                <>
                  <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t('retestSelectedCount')}: {retestSelectedKeys.length} / {retestResults.length}
                  </div>
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                    {retestResults.map((issue) => {
                      const checked = retestSelectedKeys.includes(issue.key);
                      return (
                        <label
                          key={issue.key}
                          className="flex items-center gap-2.5 p-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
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
                          <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                            {issue.key}
                          </span>
                          <span className="text-slate-800 dark:text-slate-200 truncate flex-1">{issue.title}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0">
                            {issue.status}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t('runTitle')} *
                      </label>
                      <Input
                        type="text"
                        required
                        value={retestTitle}
                        onChange={(e) => setRetestTitle(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {t('environment')}
                      </label>
                      <Input
                        type="text"
                        placeholder={t('environmentPlaceholder')}
                        value={retestEnv}
                        onChange={(e) => setRetestEnv(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setRetestOpen(false)}
                    >
                      {t('cancel')}
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={retestCreating || retestSelectedKeys.length === 0}
                    >
                      {retestCreating ? '...' : t('retestCreateRunBtn')}
                    </Button>
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      </Dialog>

      <Dialog
        open={compareOpen}
        onOpenChange={(open) => {
          if (!open) setCompareOpen(false);
        }}
        title={t('compareTitle')}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('compareBase')}
              </label>
              <AppSelect
                size="sm"
                className="w-full"
                value={compareBaseId}
                onValueChange={setCompareBaseId}
                options={runs.map((r) => ({ value: r.id, label: r.title }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('compareTarget')}
              </label>
              <AppSelect
                size="sm"
                className="w-full"
                value={compareTargetId}
                onValueChange={setCompareTargetId}
                options={runs.map((r) => ({ value: r.id, label: r.title }))}
              />
            </div>
          </div>

          {compareError && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
              {compareError}
            </div>
          )}

          {compareLoading ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">{t('loading')}</div>
          ) : compareData ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30">
                  <div className="text-lg font-bold text-rose-700 dark:text-rose-300">
                    {compareData.summary.regressions}
                  </div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-300">
                    {t('compareRegressions')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30">
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    {compareData.summary.fixed}
                  </div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                    {t('compareFixed')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30">
                  <div className="text-lg font-bold text-indigo-700 dark:text-indigo-300">
                    {compareData.summary.added}
                  </div>
                  <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
                    {t('compareAdded')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="text-lg font-bold text-slate-700 dark:text-slate-200">
                    {compareData.summary.removed}
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('compareRemoved')}
                  </div>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={compareOnlyDiffs}
                  onChange={(e) => setCompareOnlyDiffs(e.target.checked)}
                />
                <span>{t('compareOnlyDiffs')}</span>
              </label>

              {(() => {
                const visibleEntries = compareOnlyDiffs
                  ? compareData.entries.filter((e) => e.category !== 'unchanged')
                  : compareData.entries;

                if (visibleEntries.length === 0) {
                  return (
                    <div className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                      {t('compareNoDiffs')}
                    </div>
                  );
                }

                const catBadge: Record<string, string> = {
                  regression: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
                  fixed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
                  added: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300',
                  removed: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
                  changed: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
                  unchanged: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
                };

                const catLabel: Record<string, string> = {
                  regression: t('compareRegressions'),
                  fixed: t('compareFixed'),
                  added: t('compareAdded'),
                  removed: t('compareRemoved'),
                  changed: t('compareChanged'),
                  unchanged: t('compareUnchanged'),
                };

                return (
                  <div className="max-h-80 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {visibleEntries.map((entry) => (
                      <div
                        key={entry.testItemId}
                        className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-300 shrink-0">
                            {entry.code}
                          </span>
                          <span className="text-slate-900 dark:text-slate-100 truncate">
                            {entry.title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.baseStatus ? t(entry.baseStatus) : '—'} →{' '}
                            {entry.targetStatus ? t(entry.targetStatus) : '—'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${catBadge[entry.category]}`}>
                            {catLabel[entry.category]}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
