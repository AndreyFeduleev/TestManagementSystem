import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Bug, Check, ChevronDown, ChevronLeft, ChevronRight, FileText, Link2, Lock, Paperclip, RefreshCw, RotateCcw, RotateCw, Trash2, X } from 'lucide-react';
import { api, ApiError, fileToBase64 } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { AppSelect } from '../components/ui/Select';
import { AutoTextarea } from '../components/ui/Textarea';
import { useI18n } from '../i18n';
import {
  can,
  type IssueProvider,
  type ProjectIntegration,
  type PublicUser,
  type RemoteTrackerFieldMeta,
  type RunItem,
  type RunItemStatus,
  type SubItemResult,
  type TestRun,
  type TrackerCustomFieldInput,
  type TrackerCustomFieldType,
} from '../types';

interface RunnerPageProps {
  runId: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

const STATUS_STYLE: Record<RunItemStatus, string> = {
  untested: 'bg-slate-100 text-slate-700',
  passed: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-rose-100 text-rose-800',
  blocked: 'bg-amber-100 text-amber-800',
  skipped: 'bg-slate-200 text-slate-700',
};

export function RunnerPage({ runId, user, onNavigate }: RunnerPageProps) {
  const { t, formatError } = useI18n();
  const [run, setRun] = useState<TestRun | null>(null);
  const [items, setItems] = useState<RunItem[]>([]);
  const [filter, setFilter] = useState<'all' | RunItemStatus>('all');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [actualDraft, setActualDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [issueKey, setIssueKey] = useState('');
  const [issueUrl, setIssueUrl] = useState('');
  const [issueProvider, setIssueProvider] = useState<IssueProvider>('youtrack');
  const [confirmIssueId, setConfirmIssueId] = useState<string | null>(null);
  const [deletingIssue, setDeletingIssue] = useState(false);
  const [integrations, setIntegrations] = useState<ProjectIntegration[]>([]);
  const [bugModalOpen, setBugModalOpen] = useState(false);
  const [bugIntegrationId, setBugIntegrationId] = useState('');
  const [bugTitle, setBugTitle] = useState('');
  const [bugDesc, setBugDesc] = useState('');
  const [bugFieldsMeta, setBugFieldsMeta] = useState<RemoteTrackerFieldMeta[]>([]);
  const [bugCustomFields, setBugCustomFields] = useState<TrackerCustomFieldInput[]>([]);
  const [bugSubmitting, setBugSubmitting] = useState(false);
  const [bugError, setBugError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notesSaved, setNotesSaved] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [confirmAttachmentId, setConfirmAttachmentId] = useState<string | null>(null);
  const [statusLinkId, setStatusLinkId] = useState<string | null>(null);
  const [targetRemoteStatus, setTargetRemoteStatus] = useState('Verified');
  const [includeNotesInStatus, setIncludeNotesInStatus] = useState(true);
  const [pushingStatus, setPushingStatus] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null);

  const canWrite = can(user.role, 'runs.write');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getRun(runId);
      setRun(res.run);
      setItems(res.items);
      const intRes = await api.listIntegrations(res.run.projectId);
      setIntegrations(intRes.integrations.filter((i) => i.isEnabled));
      if (res.items.length > 0) {
        setActiveId((prev) => {
          if (prev && res.items.some((i) => i.id === prev)) {
            return prev;
          }
          const first = res.items[0]!;
          setActualDraft(first.actualResult ?? '');
          setCommentDraft(first.comment ?? '');
          return first.id;
        });
      }
    } finally {
      setLoading(false);
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectItem = (item: RunItem) => {
    setActiveId(item.id);
    setActualDraft(item.actualResult ?? '');
    setCommentDraft(item.comment ?? '');
    setNotesSaved(false);
  };

  const isViewerSandbox = user.role === 'viewer';

  const computeLocalStats = (list: RunItem[]) => {
    const next = { total: list.length, untested: 0, passed: 0, failed: 0, blocked: 0, skipped: 0 };
    for (const it of list) next[it.status]++;
    return next;
  };

  const computeLocalChecklistStatus = (totalItems: number, results: SubItemResult[]): RunItemStatus => {
    if (totalItems === 0 || results.length === 0) return 'untested';
    const statuses = results.map((r) => r.status);
    if (statuses.includes('failed')) return 'failed';
    if (statuses.includes('blocked')) return 'blocked';
    const answered = statuses.filter((s) => s !== 'untested').length;
    if (answered < totalItems) return 'untested';
    if (statuses.every((s) => s === 'skipped')) return 'skipped';
    return 'passed';
  };

  const updateStatus = async (runItem: RunItem, status: RunItemStatus) => {
    setActionError(null);
    if (isViewerSandbox) {
      setItems((prev) => {
        const nextList = prev.map((it) => (it.id === runItem.id ? { ...it, status } : it));
        setRun((r) => (r ? { ...r, stats: computeLocalStats(nextList) } : r));
        return nextList;
      });
      return;
    }
    try {
      const res = await api.updateRunItem(runItem.id, { status });
      setItems((prev) => prev.map((it) => (it.id === runItem.id ? res.runItem : it)));
      setRun((prev) => (prev ? { ...prev, stats: res.stats } : prev));
    } catch (err) {
      setActionError(formatError(err));
    }
  };

  const updateChecklistSubItem = async (
    runItem: RunItem,
    subItemId: string,
    status: RunItemStatus,
  ) => {
    setActionError(null);
    if (isViewerSandbox) {
      setItems((prev) => {
        const nextList = prev.map((it) => {
          if (it.id !== runItem.id) return it;
          const map = new Map<string, SubItemResult>(it.itemResults.map((r) => [r.itemId, r]));
          map.set(subItemId, { itemId: subItemId, status });
          const nextResults = Array.from(map.values());
          const nextStatus = computeLocalChecklistStatus(it.snapshot.checklistItems.length, nextResults);
          return { ...it, itemResults: nextResults, status: nextStatus };
        });
        setRun((r) => (r ? { ...r, stats: computeLocalStats(nextList) } : r));
        return nextList;
      });
      return;
    }

    // Optimistic update so rapid sequential clicks are reflected immediately
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== runItem.id) return it;
        const map = new Map<string, SubItemResult>(
          it.itemResults.map((r) => [r.itemId, r]),
        );
        map.set(subItemId, { itemId: subItemId, status });
        return { ...it, itemResults: Array.from(map.values()) };
      }),
    );

    try {
      const res = await api.updateRunItem(runItem.id, {
        subItemPatch: { itemId: subItemId, status },
      });
      setItems((prev) => prev.map((it) => (it.id === runItem.id ? res.runItem : it)));
      setRun((prev) => (prev ? { ...prev, stats: res.stats } : prev));
    } catch (err) {
      setActionError(formatError(err));
      await load();
    }
  };

  const handleUploadAttachment = async (
    e: React.ChangeEvent<HTMLInputElement>,
    runItem: RunItem,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingFile(true);
    setActionError(null);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await api.uploadRunItemAttachment(runItem.id, {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
      });
      setItems((prev) =>
        prev.map((it) =>
          it.id === runItem.id
            ? { ...it, attachments: [...(it.attachments ?? []), res.attachment] }
            : it,
        ),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    setActionError(null);
    try {
      await api.deleteAttachment(attachmentId);
      setConfirmAttachmentId(null);
      setItems((prev) =>
        prev.map((it) => ({
          ...it,
          attachments: (it.attachments ?? []).filter((a) => a.id !== attachmentId),
        })),
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const saveNotes = async (runItem: RunItem) => {
    setActionError(null);
    setNotesSaved(false);
    try {
      const res = await api.updateRunItem(runItem.id, {
        actualResult: actualDraft.trim() || null,
        comment: commentDraft.trim() || null,
      });
      setItems((prev) => prev.map((it) => (it.id === runItem.id ? res.runItem : it)));
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2500);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleAddIssue = async (e: React.FormEvent, runItem: RunItem) => {
    e.preventDefault();
    if (!issueKey.trim()) return;
    setActionError(null);
    try {
      await api.addRunItemIssue(runItem.id, {
        provider: issueProvider,
        externalKey: issueKey.trim(),
        externalUrl: issueUrl.trim() || null,
      });
      setIssueKey('');
      setIssueUrl('');
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleDeleteIssue = async (issueId: string) => {
    setDeletingIssue(true);
    setActionError(null);
    try {
      await api.deleteIssueLink(issueId);
      setConfirmIssueId(null);
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    } finally {
      setDeletingIssue(false);
    }
  };

  const handleSyncIssue = async (issueId: string) => {
    setActionError(null);
    try {
      await api.syncIssueLink(issueId);
      await load();
    } catch (err) {
      setActionError(formatError(err));
    }
  };

  const handlePushIssueStatus = async (e: React.FormEvent, linkId: string) => {
    e.preventDefault();
    if (!targetRemoteStatus.trim()) return;
    setPushingStatus(true);
    setActionError(null);
    setStatusFeedback(null);
    try {
      const notes: string[] = [];
      if (includeNotesInStatus) {
        if (actualDraft.trim()) notes.push(`Actual result: ${actualDraft.trim()}`);
        if (commentDraft.trim()) notes.push(`Comment: ${commentDraft.trim()}`);
      }
      const res = await api.updateRemoteIssueStatus(linkId, {
        status: targetRemoteStatus.trim(),
        ...(notes.length > 0 ? { comment: notes.join('\n') } : {}),
      });
      setStatusLinkId(null);
      setStatusFeedback(
        `${t('pushStatusSuccess')}: ${res.issueLink.externalKey} → ${res.issueLink.cachedStatus ?? targetRemoteStatus.trim()}`,
      );
      await load();
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setPushingStatus(false);
    }
  };

  const loadBugFields = async (intId: string) => {
    if (!intId) {
      setBugFieldsMeta([]);
      setBugCustomFields([]);
      return;
    }
    try {
      const res = await api.getIntegrationFields(intId);
      setBugFieldsMeta(res.fields);
      setBugCustomFields(
        res.fields
          .filter((f) => f.required)
          .map((f) => ({
            name: f.name,
            value: f.options[0] ?? '',
            type: f.type,
          })),
      );
    } catch {
      setBugFieldsMeta([]);
      setBugCustomFields([]);
    }
  };

  const openBugModal = (runItem: RunItem) => {
    const firstInt = integrations[0];
    const intId = firstInt?.id ?? '';
    setBugIntegrationId(intId);
    setBugTitle(`[${runItem.snapshot.code}] ${runItem.snapshot.title}`);

    const lines: string[] = [];
    if (run?.environment) lines.push(`Environment: ${run.environment}`);
    if (runItem.snapshot.preconditions) {
      lines.push(`Preconditions: ${runItem.snapshot.preconditions}`);
    }
    if (runItem.snapshot.kind === 'case' && runItem.snapshot.steps.length > 0) {
      lines.push('', 'Steps:');
      runItem.snapshot.steps.forEach((s, i) => {
        lines.push(`${i + 1}. ${s.action} -> ${s.expectedResult}`);
      });
    } else if (runItem.snapshot.checklistItems.length > 0) {
      lines.push('', 'Checklist:');
      runItem.snapshot.checklistItems.forEach((ci) => {
        const st =
          runItem.itemResults.find((r) => r.itemId === ci.id)?.status ?? 'untested';
        lines.push(`- [${st}] ${ci.title}`);
      });
    }
    if (actualDraft.trim()) lines.push('', `Actual result: ${actualDraft.trim()}`);
    if (commentDraft.trim()) lines.push(`Comment: ${commentDraft.trim()}`);

    setBugDesc(lines.join('\n'));
    setBugError(null);
    setBugModalOpen(true);
    void loadBugFields(firstInt?.id ?? '');
  };

  const handleCreateBugSubmit = async (e: React.FormEvent, runItem: RunItem) => {
    e.preventDefault();
    setBugSubmitting(true);
    setBugError(null);
    try {
      const validCustomFields = bugCustomFields
        .filter((f) => f.name.trim() && f.value.trim())
        .map((f) => ({
          name: f.name.trim(),
          value: f.value.trim(),
          type: f.type,
        }));
      await api.createRemoteBug(runItem.id, {
        integrationId: bugIntegrationId || undefined,
        title: bugTitle.trim(),
        description: bugDesc,
        ...(validCustomFields.length > 0 ? { customFields: validCustomFields } : {}),
      });
      setBugModalOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiError && typeof err.rawDetails?.missingField === 'string') {
        const missing = err.rawDetails.missingField;
        setBugCustomFields((prev) =>
          prev.some((f) => f.name.toLowerCase() === missing.toLowerCase())
            ? prev
            : [...prev, { name: missing, value: '', type: 'enum' }],
        );
        setBugError(`${formatError(err)} — ${t('bugMissingFieldHint')}`);
      } else {
        setBugError(formatError(err));
      }
    } finally {
      setBugSubmitting(false);
    }
  };

  const [rerunning, setRerunning] = useState(false);
  const [mobileTab, setMobileTab] = useState<'test' | 'list'>('test');
  const [expandedChecklistIds, setExpandedChecklistIds] = useState<Set<string>>(new Set());

  const toggleChecklistHint = (ciId: string) => {
    setExpandedChecklistIds((prev) => {
      const next = new Set(prev);
      if (next.has(ciId)) next.delete(ciId);
      else next.add(ciId);
      return next;
    });
  };

  const handleRerunFailed = async () => {
    if (!run || rerunning) return;
    setRerunning(true);
    setActionError(null);
    try {
      const res = await api.rerunFailed(run.id);
      onNavigate(`/runs/${res.run.id}`);
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setRerunning(false);
    }
  };

  const toggleRunStatus = async () => {
    if (!run) return;
    const nextStatus = run.status === 'open' ? 'closed' : 'open';
    const res = await api.updateRun(run.id, { status: nextStatus });
    setRun(res.run);
  };

  const isClosed = run?.status === 'closed';
  const editable = canWrite && !isClosed;
  const canInteractiveMark = editable || (isViewerSandbox && !isClosed);
  const filteredItems =
    filter === 'all' ? items : items.filter((i) => i.status === filter);
  const selectedItem =
    filteredItems.find((i) => i.id === activeId) ?? filteredItems[0] ?? null;
  const nextUntestedItem = items.find(
    (i) => i.status === 'untested' && i.id !== selectedItem?.id,
  );

  useEffect(() => {
    if (loading || !run) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (bugModalOpen || Boolean(statusLinkId)) return;

      const target = e.target as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      const isEditable = (el: HTMLElement | null) =>
        Boolean(
          el &&
            (el.tagName === 'INPUT' ||
              el.tagName === 'TEXTAREA' ||
              el.tagName === 'SELECT' ||
              el.isContentEditable),
        );
      if (isEditable(target) || isEditable(active)) return;

      if (canInteractiveMark && selectedItem) {
        if (e.code === 'Digit1') {
          e.preventDefault();
          void updateStatus(selectedItem, 'passed');
          return;
        }
        if (e.code === 'Digit2') {
          e.preventDefault();
          void updateStatus(selectedItem, 'failed');
          return;
        }
        if (e.code === 'Digit3') {
          e.preventDefault();
          void updateStatus(selectedItem, 'blocked');
          return;
        }
        if (e.code === 'Digit4') {
          e.preventDefault();
          void updateStatus(selectedItem, 'skipped');
          return;
        }
      }

      if (e.code === 'KeyN' || e.code === 'ArrowRight') {
        if (nextUntestedItem) {
          e.preventDefault();
          if (filter !== 'all' && filter !== 'untested') {
            setFilter('all');
          }
          selectItem(nextUntestedItem);
        } else if (filteredItems.length > 0 && selectedItem) {
          const idx = filteredItems.findIndex((i) => i.id === selectedItem.id);
          const next = filteredItems[idx + 1];
          if (next) {
            e.preventDefault();
            selectItem(next);
          }
        }
      } else if ((e.code === 'KeyP' || e.code === 'ArrowLeft') && filteredItems.length > 0 && selectedItem) {
        const idx = filteredItems.findIndex((i) => i.id === selectedItem.id);
        const prev = idx > 0 ? filteredItems[idx - 1] : undefined;
        if (prev) {
          e.preventDefault();
          selectItem(prev);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (loading || !run) {
    return <div className="text-sm text-slate-500">{t('loading')}</div>;
  }

  const total = Math.max(run.stats.total, 1);
  const completedCount = run.stats.total - run.stats.untested;
  const progressPct = Math.round((completedCount / total) * 100);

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
          onClick={() => onNavigate(`/projects/${run.projectId}/runs`)}
          className="hover:text-indigo-600 cursor-pointer"
        >
          {t('testRuns')}
        </button>
        <span>/</span>
        <span className="font-medium text-slate-700 truncate">{run.title}</span>
      </div>

      {/* Header */}
      {isViewerSandbox && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <span>{t('viewerSandboxBanner')}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-2.5 py-1 rounded-md bg-white border border-amber-300 font-medium hover:bg-amber-100 cursor-pointer shrink-0"
          >
            {t('viewerSandboxReset')}
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate(`/projects/${run.projectId}/runs`)}
              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-bold text-slate-900">{run.title}</h1>
              {run.environment && (
                <div className="text-xs text-slate-500">{run.environment}</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
              {progressPct}% {t('progressCompleted')}
            </span>
            {canWrite && (run.stats.failed > 0 || run.stats.blocked > 0) && (
              <button
                type="button"
                disabled={rerunning}
                onClick={handleRerunFailed}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-medium hover:bg-amber-100 cursor-pointer disabled:opacity-50"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span className="sm:hidden">{t('rerunFailedShort')}</span>
                <span className="hidden sm:inline">{t('rerunFailed')}</span>
              </button>
            )}
            <a
              href={api.runReportHtmlUrl(runId)}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span className="sm:hidden">{t('htmlReportShort')}</span>
              <span className="hidden sm:inline">{t('htmlReport')}</span>
            </a>
            {canWrite && (
              <button
                type="button"
                onClick={toggleRunStatus}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isClosed ? <RotateCcw className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span className="sm:hidden">{isClosed ? t('reopenRunShort') : t('closeRunShort')}</span>
                <span className="hidden sm:inline">{isClosed ? t('reopenRun') : t('closeRun')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
          <div
            className="bg-emerald-500"
            style={{ width: `${(run.stats.passed / total) * 100}%` }}
          />
          <div
            className="bg-rose-500"
            style={{ width: `${(run.stats.failed / total) * 100}%` }}
          />
          <div
            className="bg-amber-400"
            style={{ width: `${(run.stats.blocked / total) * 100}%` }}
          />
          <div
            className="bg-slate-400"
            style={{ width: `${(run.stats.skipped / total) * 100}%` }}
          />
        </div>

        <div className="flex overflow-x-auto sm:flex-wrap gap-1.5 pb-0.5">
          {(['all', 'untested', 'passed', 'failed', 'blocked'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                filter === f
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {f === 'all' ? `${t('all')} (${run.stats.total})` : `${t(f)} (${run.stats[f]})`}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {actionError}
        </div>
      )}

      {/* Mobile (< md) switcher + Prev/Next bar */}
      {(() => {
        const curIdx = selectedItem ? filteredItems.findIndex((i) => i.id === selectedItem.id) : -1;
        const prevItem = curIdx > 0 ? filteredItems[curIdx - 1] : undefined;
        const nextItem =
          curIdx >= 0 && curIdx < filteredItems.length - 1 ? filteredItems[curIdx + 1] : undefined;
        return (
          <div className="md:hidden flex items-center justify-between gap-2 bg-white rounded-xl border border-slate-200 p-1.5">
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileTab('test')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileTab === 'test'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {t('runnerTabTest')}
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('list')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileTab === 'list'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                {t('runnerTabList')} ({filteredItems.length})
              </button>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!prevItem}
                onClick={() => prevItem && selectItem(prevItem)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label={t('prevShort')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono font-medium text-slate-600 px-1.5">
                {curIdx >= 0 ? `${curIdx + 1}/${filteredItems.length}` : `0/${filteredItems.length}`}
              </span>
              <button
                type="button"
                disabled={!nextItem}
                onClick={() => nextItem && selectItem(nextItem)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-700 disabled:opacity-40 cursor-pointer"
                aria-label={t('nextShort')}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })()}

      {/* Runner body: list + active detail */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            mobileTab === 'list' ? 'block' : 'hidden'
          } md:block md:col-span-4 space-y-1.5`}
        >
          {filteredItems.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => {
                selectItem(it);
                setMobileTab('test');
              }}
              className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                selectedItem?.id === it.id
                  ? 'bg-indigo-50/70 border-indigo-400'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-xs font-semibold text-indigo-700">
                  {it.snapshot.code}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    STATUS_STYLE[it.status]
                  }`}
                >
                  {t(it.status)}
                </span>
              </div>
              <div className="text-sm font-medium text-slate-900 line-clamp-2">
                {it.snapshot.title}
              </div>
            </button>
          ))}
        </div>

        {selectedItem && (
        <div
          className={`${
            mobileTab === 'test' ? 'block' : 'hidden'
          } md:block md:col-span-8 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4`}
        >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
                    {selectedItem.snapshot.code}
                  </span>
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded ${
                      STATUS_STYLE[selectedItem.status]
                    }`}
                  >
                    {t(selectedItem.status)}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  {selectedItem.snapshot.title}
                </h2>
              </div>

              {nextUntestedItem && (
                <button
                  type="button"
                  onClick={() => {
                    if (filter !== 'all' && filter !== 'untested') {
                      setFilter('all');
                    }
                    selectItem(nextUntestedItem);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs font-medium hover:bg-indigo-100 cursor-pointer shrink-0"
                >
                  <span className="sm:hidden">{t('nextShort')}</span>
                  <span className="hidden sm:inline">{t('nextUntested')}</span>
                </button>
              )}
            </div>
            {selectedItem.snapshot.preconditions && (
              <div className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                <span className="font-semibold">{t('preconditions')}: </span>
                {selectedItem.snapshot.preconditions}
              </div>
            )}

            {/* Touch-friendly status buttons */}
            {canInteractiveMark && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  {(['passed', 'failed', 'blocked', 'skipped'] as const).map((st, idx) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateStatus(selectedItem, st)}
                      className={`py-2.5 px-3 rounded-lg text-sm font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        selectedItem.status === st
                          ? 'ring-2 ring-indigo-500 ' + STATUS_STYLE[st]
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{t(st)}</span>
                      <kbd className="hidden lg:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-black/5 border border-black/10 text-slate-500">
                        {idx + 1}
                      </kbd>
                    </button>
                  ))}
                </div>
                <div className="hidden lg:block text-[11px] text-slate-400">
                  {t('runnerHotkeysHint')}
                </div>
              </div>
            )}

            {/* Case steps */}
            {selectedItem.snapshot.kind === 'case' &&
              selectedItem.snapshot.steps.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('steps')}
                  </div>
                  {selectedItem.snapshot.steps.map((s, idx) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm space-y-1"
                    >
                      <div className="font-medium text-slate-900">
                        {idx + 1}. {s.action}
                      </div>
                      {s.expectedResult && (
                        <div className="text-xs text-slate-600">
                          → {s.expectedResult}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

            {/* Checklist interactive items */}
            {selectedItem.snapshot.kind === 'checklist' &&
              selectedItem.snapshot.checklistItems.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {t('checklistItems')}
                  </div>
                  {selectedItem.snapshot.checklistItems.map((ci) => {
                    const subStatus =
                      selectedItem.itemResults.find((r) => r.itemId === ci.id)?.status ??
                      'untested';
                    const isPassed = subStatus === 'passed';
                    const hasHint = Boolean(ci.expectedHint?.trim());
                    const isHintExpanded = expandedChecklistIds.has(ci.id);
                    return (
                      <div
                        key={ci.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {canInteractiveMark && (
                            <button
                              type="button"
                              aria-label={t('markPassedAria')}
                              aria-pressed={isPassed}
                              onClick={() =>
                                updateChecklistSubItem(
                                  selectedItem,
                                  ci.id,
                                  isPassed ? 'untested' : 'passed',
                                )
                              }
                              className={`w-11 h-11 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                isPassed
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-slate-300 text-slate-300 hover:border-emerald-400 hover:text-emerald-500'
                              }`}
                            >
                              <Check className="w-6 h-6 stroke-[2.5]" />
                            </button>
                          )}
                          <div className="min-w-0 flex-1 pt-0.5">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              {ci.section && (
                                <span className="text-[11px] font-semibold text-indigo-600 uppercase">
                                  [{ci.section}]
                                </span>
                              )}
                              {hasHint ? (
                                <button
                                  type="button"
                                  onClick={() => toggleChecklistHint(ci.id)}
                                  className="text-left text-sm font-medium text-slate-900 hover:text-indigo-700 cursor-pointer"
                                >
                                  {ci.title}
                                </button>
                              ) : (
                                <span className="text-sm font-medium text-slate-900">{ci.title}</span>
                              )}
                              {hasHint && (
                                <button
                                  type="button"
                                  onClick={() => toggleChecklistHint(ci.id)}
                                  aria-expanded={isHintExpanded}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                                >
                                  <span>{isHintExpanded ? t('detailsHide') : t('detailsShow')}</span>
                                  <ChevronDown
                                    className={`w-3 h-3 transition-transform ${isHintExpanded ? 'rotate-180' : ''}`}
                                  />
                                </button>
                              )}
                            </div>
                            {hasHint && isHintExpanded && (
                              <div className="text-xs text-slate-600 mt-1.5 pt-1.5 border-t border-slate-200/80 whitespace-pre-wrap break-words">
                                {ci.expectedHint}
                              </div>
                            )}
                          </div>
                        </div>
                        {canInteractiveMark ? (
                          <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-1 shrink-0 w-full sm:w-auto">
                            {(['failed', 'blocked', 'skipped'] as const).map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => updateChecklistSubItem(selectedItem, ci.id, st)}
                                className={`min-h-[40px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg text-xs font-medium border cursor-pointer text-center ${
                                  subStatus === st
                                    ? STATUS_STYLE[st] + ' border-current'
                                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {st === 'failed'
                                  ? t('checkFailShort')
                                  : st === 'blocked'
                                    ? t('checkBlockShort')
                                    : t('checkSkipShort')}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium ${
                              STATUS_STYLE[subStatus]
                            }`}
                          >
                            {t(subStatus)}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

            {/* Actual result & comment */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <AutoTextarea
                  minHeightPx={72}
                  maxHeightPx={200}
                  disabled={!editable}
                  value={actualDraft}
                  onChange={(e) => setActualDraft(e.target.value)}
                  placeholder={t('actualResultPlaceholder')}
                />
                <AutoTextarea
                  minHeightPx={72}
                  maxHeightPx={200}
                  disabled={!editable}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder={t('commentPlaceholder')}
                />
              </div>
              {editable && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => saveNotes(selectedItem)}
                    className="min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-slate-800 text-white text-xs font-medium hover:bg-slate-900 cursor-pointer"
                  >
                    {t('saveResult')}
                  </button>
                  {notesSaved && (
                    <span className="text-xs font-medium text-emerald-700">
                      {t('savedFeedback')}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Attachments */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('attachments')}
                </div>
                {editable && (
                  <label className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3 sm:px-2.5 py-2 sm:py-1 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                    <Paperclip className="w-3.5 h-3.5" />
                    <span>{uploadingFile ? t('uploading') : t('attachFile')}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,.txt,.log,.json,.csv,.pdf,.zip"
                      disabled={uploadingFile}
                      onChange={(e) => handleUploadAttachment(e, selectedItem)}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {(selectedItem.attachments?.length ?? 0) > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {selectedItem.attachments!.map((att) => {
                    const isImage = att.mimeType.startsWith('image/');
                    return (
                      <div
                        key={att.id}
                        className="p-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-2 min-w-0 flex-1 hover:text-indigo-700"
                        >
                          {isImage ? (
                            <img
                              src={att.url}
                              alt={att.fileName}
                              className="w-10 h-10 object-cover rounded border border-slate-200 shrink-0 bg-white"
                            />
                          ) : (
                            <span className="w-10 h-10 rounded border border-slate-200 bg-white flex items-center justify-center shrink-0 text-slate-500">
                              <FileText className="w-4 h-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-800 truncate">
                              {att.fileName}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                            </div>
                          </div>
                        </a>
                        {editable && (
                          <button
                            type="button"
                            onClick={() => setConfirmAttachmentId(att.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Linked issues */}
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {t('linkedIssues')}
                </div>
                {editable && integrations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openBugModal(selectedItem)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-100 cursor-pointer"
                  >
                    <Bug className="w-3.5 h-3.5" />
                    <span>{t('createBugBtn')}</span>
                  </button>
                )}
              </div>
              {selectedItem.issueLinks.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selectedItem.issueLinks.map((link) => (
                    <div
                      key={link.id}
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 text-xs"
                    >
                      <Link2 className="w-3 h-3 text-slate-500" />
                      <span className="uppercase text-[10px] text-slate-500">{link.provider}</span>
                      {link.externalUrl ? (
                        <a
                          href={link.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-indigo-700 hover:underline"
                        >
                          {link.externalKey}
                        </a>
                      ) : (
                        <span className="font-semibold text-slate-800">{link.externalKey}</span>
                      )}
                      {link.cachedStatus && (
                        <span className="px-1.5 py-0.5 rounded bg-white text-[10px] font-medium text-slate-700 border border-slate-200">
                          {link.cachedStatus}
                        </span>
                      )}
                      {editable && (link.provider === 'youtrack' || link.provider === 'jira') && (
                        <button
                          type="button"
                          title={t('syncStatus')}
                          onClick={() => handleSyncIssue(link.id)}
                          className="text-slate-400 hover:text-indigo-600 cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                      {editable &&
                        integrations.some((i) => i.provider === link.provider && i.isEnabled) && (
                          <button
                            type="button"
                            title={t('pushStatusBtn')}
                            onClick={() => {
                              setStatusFeedback(null);
                              setStatusLinkId((prev) => (prev === link.id ? null : link.id));
                            }}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[10px] font-medium cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>{t('pushStatusBtn')}</span>
                          </button>
                        )}
                      {editable && (
                        <button
                          type="button"
                          onClick={() => setConfirmIssueId(link.id)}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {statusFeedback && (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                  {statusFeedback}
                </div>
              )}

              {statusLinkId && (
                <form
                  onSubmit={(e) => handlePushIssueStatus(e, statusLinkId)}
                  className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-900">
                      {t('pushStatusTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStatusLinkId(null)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {['Verified', 'Fixed', 'Closed', 'Reopened', 'In Progress'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setTargetRemoteStatus(preset)}
                        className={`px-2 py-1 rounded text-xs font-medium border cursor-pointer ${
                          targetRemoteStatus === preset
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      type="text"
                      required
                      value={targetRemoteStatus}
                      onChange={(e) => setTargetRemoteStatus(e.target.value)}
                      placeholder={t('pushStatusTarget')}
                      className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                    <button
                      type="submit"
                      disabled={pushingStatus}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {pushingStatus ? '...' : t('pushStatusSubmit')}
                    </button>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeNotesInStatus}
                      onChange={(e) => setIncludeNotesInStatus(e.target.checked)}
                    />
                    <span>{t('pushStatusIncludeNotes')}</span>
                  </label>
                </form>
              )}

              {editable && (
                <form
                  onSubmit={(e) => handleAddIssue(e, selectedItem)}
                  className="flex flex-col sm:flex-row sm:flex-wrap gap-2"
                >
                  <div className="flex gap-2">
                    <AppSelect
                      size="sm"
                      value={issueProvider}
                      onValueChange={(val) => setIssueProvider(val as IssueProvider)}
                      options={[
                        { value: 'youtrack', label: 'YouTrack' },
                        { value: 'jira', label: 'Jira' },
                        { value: 'generic', label: 'URL' },
                      ]}
                      className="w-28 shrink-0"
                    />
                    <input
                      type="text"
                      value={issueKey}
                      onChange={(e) => setIssueKey(e.target.value)}
                      placeholder={t('issueKeyShortPlaceholder')}
                      className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs flex-1 min-w-0 sm:w-36 sm:flex-none"
                    />
                  </div>
                  <div className="flex gap-2 flex-1 min-w-0">
                    <input
                      type="url"
                      value={issueUrl}
                      onChange={(e) => setIssueUrl(e.target.value)}
                      placeholder={t('issueUrlPlaceholder')}
                      className="min-h-[40px] sm:min-h-0 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs flex-1 min-w-0"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      {t('addIssue')}
                    </button>
                  </div>
                </form>
              )}
              {editable && integrations.length === 0 && (
                <p className="text-[11px] text-slate-500">
                  {t('noIntegrationHint')}{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/settings')}
                    className="text-indigo-600 hover:underline cursor-pointer"
                  >
                    {t('settings')}
                  </button>
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmIssueId !== null}
        title={t('confirmDeleteTitle')}
        message={t('confirmDeleteIssue')}
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        loading={deletingIssue}
        onCancel={() => setConfirmIssueId(null)}
        onConfirm={() => {
          if (confirmIssueId) void handleDeleteIssue(confirmIssueId);
        }}
      />

      <ConfirmModal
        open={confirmAttachmentId !== null}
        title={t('confirmDeleteTitle')}
        message={t('confirmDeleteAttachment')}
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirmAttachmentId(null)}
        onConfirm={() => {
          if (confirmAttachmentId) void handleDeleteAttachment(confirmAttachmentId);
        }}
      />

      {bugModalOpen && selectedItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">{t('createBugTitle')}</h3>
              <button
                type="button"
                onClick={() => setBugModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {bugError && (
              <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                {bugError}
              </div>
            )}
            <form onSubmit={(e) => handleCreateBugSubmit(e, selectedItem)} className="space-y-3">
              {integrations.length > 1 && (
                <AppSelect
                  value={bugIntegrationId}
                  onValueChange={(val) => {
                    setBugIntegrationId(val);
                    void loadBugFields(val);
                  }}
                  options={integrations.map((intItem) => ({
                    value: intItem.id,
                    label: `${intItem.provider.toUpperCase()} — ${intItem.name}`,
                  }))}
                  className="w-full"
                />
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('bugTitleLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={bugTitle}
                  onChange={(e) => setBugTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('bugDescLabel')}
                </label>
                <AutoTextarea
                  minHeightPx={100}
                  maxHeightPx={200}
                  value={bugDesc}
                  onChange={(e) => setBugDesc(e.target.value)}
                  className="font-mono"
                />
              </div>

              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    {t('bugCustomFieldsTitle')}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setBugCustomFields((prev) => [
                        ...prev,
                        { name: '', value: '', type: 'enum' },
                      ])
                    }
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    {t('bugAddCustomField')}
                  </button>
                </div>
                {bugCustomFields.map((cf, idx) => {
                  const meta = bugFieldsMeta.find(
                    (m) => m.name.toLowerCase() === cf.name.toLowerCase(),
                  );
                  return (
                    <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={cf.name}
                        placeholder={t('bugCustomFieldName')}
                        onChange={(e) =>
                          setBugCustomFields((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, name: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-4 px-2 py-1.5 rounded border border-slate-300 text-xs"
                      />
                      {meta && meta.options.length > 0 ? (
                        <AppSelect
                          size="sm"
                          value={cf.value}
                          onValueChange={(val) =>
                            setBugCustomFields((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, value: val } : row)),
                            )
                          }
                          options={[
                            { value: '', label: '—' },
                            ...meta.options.map((opt) => ({ value: opt, label: opt })),
                          ]}
                          className="col-span-5"
                        />
                      ) : (
                        <input
                          type="text"
                          value={cf.value}
                          placeholder={t('bugCustomFieldValue')}
                          onChange={(e) =>
                            setBugCustomFields((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, value: e.target.value } : row,
                              ),
                            )
                          }
                          className="col-span-5 px-2 py-1.5 rounded border border-slate-300 text-xs"
                        />
                      )}
                      <AppSelect
                        size="sm"
                        value={cf.type}
                        onValueChange={(val) =>
                          setBugCustomFields((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, type: val as TrackerCustomFieldType }
                                : row,
                            ),
                          )
                        }
                        options={[
                          { value: 'enum', label: 'Enum' },
                          { value: 'state', label: 'State' },
                          { value: 'owned', label: 'Owned' },
                          { value: 'text', label: 'Text' },
                          { value: 'multi_enum', label: 'Multi' },
                        ]}
                        className="col-span-2"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBugCustomFields((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBugModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={bugSubmitting}
                  className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-medium hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {bugSubmitting ? '...' : t('createBugBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
