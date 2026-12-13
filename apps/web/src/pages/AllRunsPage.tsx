import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Play, Plus } from 'lucide-react';
import { api } from '../api';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Dialog } from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import { can, type GlobalRunSummary, type Project, type PublicUser } from '../types';

interface AllRunsPageProps {
  user: PublicUser;
  onNavigate: (path: string) => void;
}

export function AllRunsPage({ user, onNavigate }: AllRunsPageProps) {
  const { t } = useI18n();
  const canWrite = can(user, 'runs.write');

  const [runs, setRuns] = useState<GlobalRunSummary[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'closed'>('all');
  const [searchQ, setSearchQ] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [runTitle, setRunTitle] = useState('');
  const [runEnv, setRunEnv] = useState('');
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [runsRes, projRes] = await Promise.all([
        api.listAllRuns({
          projectId: projectFilter || undefined,
          status: statusFilter === 'all' ? undefined : statusFilter,
          q: searchQ.trim() || undefined,
        }),
        api.listProjects(),
      ]);
      setRuns(runsRes.runs);
      setProjects(projRes.projects);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [projectFilter, statusFilter, searchQ]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleOpenCreateModal = () => {
    setCreateError(null);
    setRunTitle('');
    setRunEnv('');
    setSelectedProjectIds(
      projectFilter ? [projectFilter] : projects.slice(0, 1).map((p) => p.id),
    );
    setModalOpen(true);
  };

  const toggleProjectId = (pid: string) => {
    setSelectedProjectIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid],
    );
  };

  const handleCreateCrossRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!runTitle.trim() || selectedProjectIds.length === 0) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await api.createCrossProjectRun({
        title: runTitle.trim(),
        environment: runEnv.trim() || null,
        projectIds: selectedProjectIds,
      });
      setModalOpen(false);
      onNavigate(`/runs/${res.run.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold tracking-tight text-[var(--text-primary)]">
          {t('allRunsTitle')}
        </h1>
        {canWrite && projects.length > 0 && (
          <Button variant="primary" size="sm" onClick={handleOpenCreateModal}>
            <Plus className="w-4 h-4" />
            <span>{t('crossProjectRunBtn')}</span>
          </Button>
        )}
      </div>

      <Card className="p-3 flex flex-wrap items-center gap-2.5">
        <div className="flex-1 min-w-[200px]">
          <Input
            uiSize="sm"
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder={t('search')}
          />
        </div>

        <div className="w-52 max-w-full">
          <AppSelect
            size="sm"
            value={projectFilter}
            onValueChange={setProjectFilter}
            className="w-full"
            options={[
              { value: '', label: t('allProjectsOption') },
              ...projects.map((p) => ({ value: p.id, label: `${p.key} — ${p.name}` })),
            ]}
          />
        </div>

        <div className="uikit-segmented">
          {(
            [
              { id: 'all', label: t('all') },
              { id: 'open', label: t('statusOpen') },
              { id: 'closed', label: t('statusClosed') },
            ] as const
          ).map((seg) => (
            <button
              key={seg.id}
              type="button"
              onClick={() => setStatusFilter(seg.id)}
              className={`uikit-segment px-3 py-1 text-xs cursor-pointer ${
                statusFilter === seg.id
                  ? 'uikit-segment-active'
                  : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {seg.label}
            </button>
          ))}
        </div>
      </Card>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[var(--semantic-red)] text-xs">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-[var(--text-secondary)] p-4">{t('loading')}</div>
      ) : runs.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          {t('runsEmptyTitle')}
        </Card>
      ) : (
        <div className="space-y-3">
          {runs.map((r) => {
            const total = Math.max(r.stats.total, 1);
            const completed = r.stats.total - r.stats.untested;
            const pct = Math.round((completed / total) * 100);
            return (
              <Card key={r.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent-text)] font-mono text-xs font-semibold">
                        {r.projectKey}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          r.status === 'open'
                            ? 'bg-emerald-500/12 text-[var(--semantic-green)]'
                            : 'bg-black/[0.06] dark:bg-white/[0.08] text-[var(--text-secondary)]'
                        }`}
                      >
                        {r.status === 'open' ? t('statusOpen') : t('statusClosed')}
                      </span>
                      {r.environment && (
                        <span className="text-xs text-[var(--text-secondary)]">{r.environment}</span>
                      )}
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)] truncate">
                      {r.title}
                    </h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={api.runReportHtmlUrl(r.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[10px] border border-black/[0.10] dark:border-white/[0.12] bg-white/75 dark:bg-[#1C212D]/70 text-xs font-medium text-[var(--text-primary)] hover:bg-white/95 dark:hover:bg-[#252B3B]/85 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{t('htmlReport')}</span>
                    </a>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => onNavigate(`/runs/${r.id}`)}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>{t('openRunner')}</span>
                    </Button>
                  </div>
                </div>

                <div className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.10] overflow-hidden flex">
                  <div
                    className="bg-[var(--semantic-green)]"
                    style={{ width: `${(r.stats.passed / total) * 100}%` }}
                  />
                  <div
                    className="bg-[var(--semantic-red)]"
                    style={{ width: `${(r.stats.failed / total) * 100}%` }}
                  />
                  <div
                    className="bg-[var(--semantic-amber)]"
                    style={{ width: `${(r.stats.blocked / total) * 100}%` }}
                  />
                  <div
                    className="bg-[#8E8E93]"
                    style={{ width: `${(r.stats.skipped / total) * 100}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    {pct}% {t('progressCompleted')} ({completed}/{r.stats.total})
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-[var(--semantic-green)]">
                      {t('passed')}: {r.stats.passed}
                    </span>
                    <span className="text-[var(--semantic-red)]">
                      {t('failed')}: {r.stats.failed}
                    </span>
                    <span className="text-[var(--semantic-amber)]">
                      {t('blocked')}: {r.stats.blocked}
                    </span>
                    <span>
                      {t('untested')}: {r.stats.untested}
                    </span>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={t('crossProjectRunTitle')}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateCrossRun} className="space-y-4">
          {createError && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[var(--semantic-red)] text-xs">
              {createError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {t('runTitle')} *
            </label>
            <Input
              required
              value={runTitle}
              onChange={(e) => setRunTitle(e.target.value)}
              placeholder={t('runTitlePlaceholder')}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              {t('environment')}
            </label>
            <Input
              value={runEnv}
              onChange={(e) => setRunEnv(e.target.value)}
              placeholder="staging / production"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              {t('selectProjectsLabel')} *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {projects.map((p) => {
                const active = selectedProjectIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProjectId(p.id)}
                    className={`px-2.5 py-1.5 rounded-[10px] border text-xs font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--accent)] text-white border-transparent'
                        : 'bg-black/[0.04] dark:bg-white/[0.06] border-black/[0.08] dark:border-white/[0.10] text-[var(--text-primary)] hover:bg-black/[0.08] dark:hover:bg-white/[0.10]'
                    }`}
                  >
                    {p.key} — {p.name}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button size="sm" variant="outline" onClick={() => setModalOpen(false)}>
              {t('cancel')}
            </Button>
            <Button
              size="sm"
              type="submit"
              variant="primary"
              disabled={creating || !runTitle.trim() || selectedProjectIds.length === 0}
            >
              {creating ? t('loading') : t('startRun')}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
