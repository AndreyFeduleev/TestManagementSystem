import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Bot, Bug, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, Image as ImageIcon, Link2, Lock, Paperclip, RefreshCw, RotateCcw, RotateCw, Share2, Trash2, User, X } from 'lucide-react';
import { api, ApiError, fileToBase64 } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { Button, Card, Dialog, Input } from '../components/ui';
import { AppSelect } from '../components/ui/Select';
import { AutoTextarea } from '../components/ui/Textarea';
import { useI18n } from '../i18n';
import {
  can,
  type AssignableUserSummary,
  type IssueProvider,
  type ProjectIntegration,
  type PublicUser,
  type RemoteTrackerFieldMeta,
  type RunItem,
  type RunItemStatus,
  type RunReportShareSummary,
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
  untested: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  passed: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  failed: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
  blocked: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  skipped: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200',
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
  const [bugFieldsLoading, setBugFieldsLoading] = useState(false);
  const [lastAddedFieldIdx, setLastAddedFieldIdx] = useState<number | null>(null);
  const [bugBuild, setBugBuild] = useState('');
  const [bugEnv, setBugEnv] = useState('');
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
  const [copiedRunId, setCopiedRunId] = useState(false);
  const [copiedItemLink, setCopiedItemLink] = useState(false);
  const [expandedAutoTrace, setExpandedAutoTrace] = useState(false);
  const [autoLightboxUrl, setAutoLightboxUrl] = useState<{ url: string; name: string } | null>(null);
  const [assignees, setAssignees] = useState<AssignableUserSummary[]>([]);
  const [assigneeFilter, setAssigneeFilter] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [assigning, setAssigning] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shares, setShares] = useState<RunReportShareSummary[]>([]);
  const [shareLabel, setShareLabel] = useState('');
  const [shareExpiry, setShareExpiry] = useState<'never' | '7' | '30'>('30');
  const [creatingShare, setCreatingShare] = useState(false);
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null);
  const [focusedChecklistIdx, setFocusedChecklistIdx] = useState(-1);

  const canWrite = can(user.role, 'runs.write');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getRun(runId);
      setRun(res.run);
      setItems(res.items);
      const [intRes, assigneesRes] = await Promise.all([
        api.listIntegrations(res.run.projectId),
        api.listProjectAssignees(res.run.projectId).catch(() => ({ users: [] as AssignableUserSummary[] })),
      ]);
      setIntegrations(intRes.integrations.filter((i) => i.isEnabled));
      setAssignees(assigneesRes.users);
      if (res.items.length > 0) {
        const deepRunItemId = new URLSearchParams(window.location.search).get('item');
        const deepMatch = deepRunItemId
          ? res.items.find((i) => i.id === deepRunItemId)
          : undefined;
        if (deepMatch) {
          setActiveId(deepMatch.id);
          setActualDraft(deepMatch.actualResult ?? '');
          setCommentDraft(deepMatch.comment ?? '');
          setMobileTab('test');
        } else {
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
    const nextStatus: RunItemStatus = runItem.status === status ? 'untested' : status;
    if (isViewerSandbox) {
      setItems((prev) => {
        const nextList = prev.map((it) =>
          it.id === runItem.id ? { ...it, status: nextStatus } : it,
        );
        setRun((r) => (r ? { ...r, stats: computeLocalStats(nextList) } : r));
        return nextList;
      });
      return;
    }
    try {
      const res = await api.updateRunItem(runItem.id, { status: nextStatus });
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
    setBugFieldsLoading(true);
    try {
      const res = await api.getIntegrationFields(intId);
      setBugFieldsMeta(res.fields);
      setBugCustomFields(
        res.fields
          .filter((f) => f.required)
          .map((f) => ({
            name: f.name,
            value: '',
            type: f.type,
            ...(f.rawType ? { rawType: f.rawType } : {}),
          })),
      );
    } catch {
      setBugFieldsMeta([]);
      setBugCustomFields([]);
    } finally {
      setBugFieldsLoading(false);
    }
  };

  const syncBugContextLine = (desc: string, label: string, nextValue: string): string => {
    const lines = desc.split('\n');
    const prefix = `${label}: `;
    const idx = lines.findIndex((l) => l.startsWith(prefix));
    const trimmed = nextValue.trim();
    if (trimmed) {
      if (idx >= 0) {
        lines[idx] = `${prefix}${trimmed}`;
      } else {
        const runIdx = lines.findIndex((l) => l.startsWith('Run: '));
        lines.splice(runIdx >= 0 ? runIdx + 1 : 0, 0, `${prefix}${trimmed}`);
      }
    } else if (idx >= 0) {
      lines.splice(idx, 1);
    }
    return lines.join('\n');
  };

  const openBugModal = (
    runItem: RunItem,
    targetCi?: RunItem['snapshot']['checklistItems'][number],
  ) => {
    const firstInt = integrations[0];
    const intId = firstInt?.id ?? '';
    setBugIntegrationId(intId);

    const savedBuild =
      (typeof window !== 'undefined'
        ? window.localStorage.getItem(`testfed_run_build_${runId}`)
        : null) ?? '';
    const initialEnv = run?.environment ?? '';
    setBugBuild(savedBuild);
    setBugEnv(initialEnv);

    setBugTitle(
      targetCi
        ? `[${runItem.snapshot.code}] ${targetCi.title}`
        : `[${runItem.snapshot.code}] ${runItem.snapshot.title}`,
    );

    const lines: string[] = [];
    if (run) lines.push(`Run: ${run.title}`);
    if (savedBuild.trim()) lines.push(`Build: ${savedBuild.trim()}`);
    if (initialEnv.trim()) lines.push(`Environment: ${initialEnv.trim()}`);
    const executorName = runItem.assignedToName || user.displayName;
    if (executorName) lines.push(`Executor: ${executorName}`);
    lines.push(`Test Item: [${runItem.snapshot.code}] ${runItem.snapshot.title}`);

    if (runItem.snapshot.preconditions) {
      lines.push('', `Preconditions: ${runItem.snapshot.preconditions}`);
    }
    if (runItem.snapshot.kind === 'case' && runItem.snapshot.steps.length > 0) {
      lines.push('', 'Steps:');
      runItem.snapshot.steps.forEach((s, i) => {
        lines.push(`${i + 1}. ${s.action}${s.expectedResult ? ` -> ${s.expectedResult}` : ''}`);
      });
    } else if (runItem.snapshot.checklistItems.length > 0) {
      if (targetCi) {
        const st =
          runItem.itemResults.find((r) => r.itemId === targetCi.id)?.status ?? 'untested';
        lines.push(
          '',
          'Checklist item:',
          `- [${st}] ${targetCi.section ? `[${targetCi.section}] ` : ''}${targetCi.title}`,
        );
        if (targetCi.expectedHint) {
          lines.push(`Expected: ${targetCi.expectedHint}`);
        }
      } else {
        const failedOrBlocked = runItem.snapshot.checklistItems.filter((ci) => {
          const st = runItem.itemResults.find((r) => r.itemId === ci.id)?.status ?? 'untested';
          return st === 'failed' || st === 'blocked';
        });
        if (failedOrBlocked.length > 0) {
          lines.push('', 'Failed / blocked checklist items:');
          failedOrBlocked.forEach((ci) => {
            const st = runItem.itemResults.find((r) => r.itemId === ci.id)?.status ?? 'failed';
            lines.push(`- [${st}] ${ci.section ? `[${ci.section}] ` : ''}${ci.title}`);
            if (ci.expectedHint) lines.push(`  Expected: ${ci.expectedHint}`);
          });
        }
      }
    }
    if (actualDraft.trim()) lines.push('', `Actual result: ${actualDraft.trim()}`);
    if (commentDraft.trim()) lines.push(`Comment: ${commentDraft.trim()}`);
    if (runItem.lastAutomation) {
      const la = runItem.lastAutomation;
      lines.push('', `Automation (CI): ${la.ciProvider.toUpperCase()} — ${la.runTitle}`);
      if (la.buildUrl) lines.push(`Build URL: ${la.buildUrl}`);
      if (la.errorMessage) lines.push(`Error: ${la.errorMessage}`);
      if (la.stackTrace) lines.push(`Stack trace:\n${la.stackTrace.slice(0, 1500)}`);
    }
    if (run) {
      lines.push(
        '',
        '---',
        `Testfed Run Result: ${window.location.origin}/runs/${run.id}?item=${runItem.id}`,
        `Testfed Case: ${window.location.origin}/projects/${run.projectId}/repository?item=${runItem.testItemId}`,
      );
    }

    setBugDesc(lines.join('\n'));
    setBugError(null);
    setBugModalOpen(true);
    void loadBugFields(firstInt?.id ?? '');
  };

  const handleCreateBugSubmit = async (e: React.FormEvent, runItem: RunItem) => {
    e.preventDefault();
    const missingReqIdx = bugCustomFields.findIndex((cf) => {
      const meta = bugFieldsMeta.find((m) => m.name.toLowerCase() === cf.name.toLowerCase());
      return Boolean(meta?.required && !cf.value.trim());
    });
    if (missingReqIdx >= 0) {
      const missingNames = bugCustomFields
        .filter((cf) => {
          const meta = bugFieldsMeta.find((m) => m.name.toLowerCase() === cf.name.toLowerCase());
          return Boolean(meta?.required && !cf.value.trim());
        })
        .map((cf) => cf.name);
      setBugError(`${t('bugMissingRequiredFields')}: ${missingNames.join(', ')}`);
      document
        .querySelector(`[data-bug-field-idx="${missingReqIdx}"]`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }

    setBugSubmitting(true);
    setBugError(null);
    try {
      const validCustomFields = bugCustomFields
        .filter((f) => f.name.trim() && f.value.trim())
        .map((f) => ({
          name: f.name.trim(),
          value: f.value.trim(),
          type: f.type,
          ...(f.rawType ? { rawType: f.rawType } : {}),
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

  const assignSingleItem = async (item: RunItem, assignedTo: string | null) => {
    if (assigning) return;
    setAssigning(true);
    setActionError(null);
    try {
      const res = await api.updateRunItem(item.id, { assignedTo });
      setItems((prev) => prev.map((it) => (it.id === res.runItem.id ? res.runItem : it)));
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setAssigning(false);
    }
  };

  const bulkAssignFiltered = async (assignedTo: string | null) => {
    if (!run || filteredItems.length === 0 || assigning) return;
    setAssigning(true);
    setActionError(null);
    try {
      await api.bulkAssignRunItems(run.id, {
        runItemIds: filteredItems.map((i) => i.id),
        assignedTo,
      });
      await load();
    } catch (err) {
      setActionError(formatError(err));
    } finally {
      setAssigning(false);
    }
  };

  const isClosed = run?.status === 'closed';
  const editable = canWrite && !isClosed;
  const canInteractiveMark = editable || (isViewerSandbox && !isClosed);
  const filteredItems = items.filter((i) => {
    if (filter !== 'all' && i.status !== filter) return false;
    if (assigneeFilter === 'mine') return i.assignedTo === user.id;
    if (assigneeFilter === 'unassigned') return !i.assignedTo;
    return true;
  });
  const selectedItem =
    filteredItems.find((i) => i.id === activeId) ?? filteredItems[0] ?? null;

  useEffect(() => {
    setFocusedChecklistIdx(-1);
  }, [selectedItem?.id]);

  useEffect(() => {
    if (assigneeFilter === 'unassigned' && !items.some((i) => !i.assignedTo)) {
      setAssigneeFilter('all');
    }
  }, [items, assigneeFilter]);
  const nextUntestedItem = (() => {
    if (items.length === 0) return undefined;
    const currentIdx = selectedItem ? items.findIndex((i) => i.id === selectedItem.id) : -1;
    if (currentIdx >= 0) {
      const after = items.slice(currentIdx + 1).find((i) => i.status === 'untested');
      if (after) return after;
      return items.slice(0, currentIdx).find((i) => i.status === 'untested');
    }
    return items.find((i) => i.status === 'untested');
  })();

  useEffect(() => {
    if (loading || !run) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (shareModalOpen || bugModalOpen || Boolean(statusLinkId)) return;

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
      } else if (selectedItem) {
        const isChecklist =
          selectedItem.snapshot.kind === 'checklist' &&
          selectedItem.snapshot.checklistItems.length > 0;
        if (isChecklist) {
          const ciList = selectedItem.snapshot.checklistItems;
          if (e.code === 'ArrowDown' || e.code === 'KeyJ') {
            if (focusedChecklistIdx < ciList.length - 1) {
              e.preventDefault();
              const nextIdx = focusedChecklistIdx + 1;
              setFocusedChecklistIdx(nextIdx);
              document
                .querySelector(`[data-checklist-idx="${nextIdx}"]`)
                ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            } else if (e.code === 'KeyJ') {
              e.preventDefault();
              window.scrollBy({ top: 120, behavior: 'smooth' });
            }
          } else if (e.code === 'ArrowUp' || e.code === 'KeyK') {
            if (focusedChecklistIdx > 0) {
              e.preventDefault();
              const prevIdx = focusedChecklistIdx - 1;
              setFocusedChecklistIdx(prevIdx);
              document
                .querySelector(`[data-checklist-idx="${prevIdx}"]`)
                ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            } else if (e.code === 'KeyK') {
              e.preventDefault();
              window.scrollBy({ top: -120, behavior: 'smooth' });
            }
          } else if (focusedChecklistIdx >= 0 && canInteractiveMark) {
            const ci = ciList[focusedChecklistIdx];
            if (!ci) return;
            const curStatus =
              selectedItem.itemResults.find((r) => r.itemId === ci.id)?.status ?? 'untested';
            if (e.code === 'Space' || e.code === 'Enter') {
              e.preventDefault();
              void updateChecklistSubItem(
                selectedItem,
                ci.id,
                curStatus === 'passed' ? 'untested' : 'passed',
              );
            } else if (e.code === 'KeyF') {
              e.preventDefault();
              void updateChecklistSubItem(
                selectedItem,
                ci.id,
                curStatus === 'failed' ? 'untested' : 'failed',
              );
            } else if (e.code === 'KeyB') {
              e.preventDefault();
              void updateChecklistSubItem(
                selectedItem,
                ci.id,
                curStatus === 'blocked' ? 'untested' : 'blocked',
              );
            } else if (e.code === 'KeyS') {
              e.preventDefault();
              void updateChecklistSubItem(
                selectedItem,
                ci.id,
                curStatus === 'skipped' ? 'untested' : 'skipped',
              );
            }
          }
        } else if (filteredItems.length > 0) {
          const idx = filteredItems.findIndex((i) => i.id === selectedItem.id);
          if (e.code === 'ArrowDown' || e.code === 'KeyJ') {
            const next = filteredItems[idx + 1];
            if (next) {
              e.preventDefault();
              selectItem(next);
            }
          } else if (e.code === 'ArrowUp' || e.code === 'KeyK') {
            const prev = idx > 0 ? filteredItems[idx - 1] : undefined;
            if (prev) {
              e.preventDefault();
              selectItem(prev);
            }
          }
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
    <div className="space-y-4 uikit-liquid-scope">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] cursor-pointer transition-colors"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <button
          type="button"
          onClick={() => onNavigate(`/projects/${run.projectId}/runs`)}
          className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] cursor-pointer transition-colors"
        >
          {t('testRuns')}
        </button>
        <span>/</span>
        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">{run.title}</span>
      </div>

      {/* Header */}
      {isViewerSandbox && (
        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
          <span>{t('viewerSandboxBanner')}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 font-medium hover:bg-amber-100 dark:hover:bg-amber-500/20 cursor-pointer shrink-0"
          >
            {t('viewerSandboxReset')}
          </button>
        </div>
      )}

      <Card className="p-4 space-y-3 uikit-card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate(`/projects/${run.projectId}/runs`)}
              className="p-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.06] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.10] cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">{run.title}</h1>
              {run.environment && (
                <div className="text-xs text-[#6E6E73] dark:text-[#98989D]">{run.environment}</div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-1 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.08] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {progressPct}% {t('progressCompleted')}
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(run.id);
                setCopiedRunId(true);
                setTimeout(() => setCopiedRunId(false), 2000);
              }}
              title={run.id}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {copiedRunId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedRunId ? t('runnerRunIdCopied') : t('runnerCopyRunId')}</span>
            </button>
            {canWrite && (run.stats.failed > 0 || run.stats.blocked > 0) && (
              <button
                type="button"
                disabled={rerunning}
                onClick={handleRerunFailed}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-500/25 cursor-pointer disabled:opacity-50"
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
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <span className="sm:hidden">{t('htmlReportShort')}</span>
              <span className="hidden sm:inline">{t('htmlReport')}</span>
            </a>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setShareModalOpen(true);
                  api
                    .listRunShares(runId)
                    .then((res) => setShares(res.shares))
                    .catch(() => setShares([]));
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('shareReportBtn')}</span>
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={toggleRunStatus}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {isClosed ? <RotateCcw className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span className="sm:hidden">{isClosed ? t('reopenRunShort') : t('closeRunShort')}</span>
                <span className="hidden sm:inline">{isClosed ? t('reopenRun') : t('closeRun')}</span>
              </button>
            )}
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-black/[0.06] dark:bg-white/[0.10] overflow-hidden flex">
          <div
            className="bg-[#34C759] dark:bg-[#30D158]"
            style={{ width: `${(run.stats.passed / total) * 100}%` }}
          />
          <div
            className="bg-[#FF3B30] dark:bg-[#FF453A]"
            style={{ width: `${(run.stats.failed / total) * 100}%` }}
          />
          <div
            className="bg-[#FF9500] dark:bg-[#FF9F0A]"
            style={{ width: `${(run.stats.blocked / total) * 100}%` }}
          />
          <div
            className="bg-[#8E8E93]"
            style={{ width: `${(run.stats.skipped / total) * 100}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="uikit-segmented overflow-x-auto max-w-full">
            {(['all', 'untested', 'passed', 'failed', 'blocked'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`uikit-segment px-2.5 py-1 text-xs cursor-pointer shrink-0 whitespace-nowrap ${
                  filter === f
                    ? 'uikit-segment-active'
                    : 'font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {f === 'all' ? `${t('all')} (${run.stats.total})` : `${t(f)} (${run.stats[f]})`}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="uikit-segmented">
            {(['all', 'mine', ...(items.some((i) => !i.assignedTo) ? (['unassigned'] as const) : [])] as const).map(
              (af) => (
              <button
                key={af}
                type="button"
                onClick={() => setAssigneeFilter(af)}
                className={`uikit-segment px-2.5 py-1 text-xs cursor-pointer shrink-0 whitespace-nowrap ${
                  assigneeFilter === af
                    ? 'uikit-segment-active'
                    : 'font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {af === 'all'
                  ? t('assigneeAll')
                  : af === 'mine'
                    ? t('assigneeMine')
                    : t('assigneeUnassigned')}
              </button>
            ))}
            </div>
            {editable && assignees.length > 0 && filteredItems.length > 0 && (
              <div className="w-52 max-w-full">
                <AppSelect
                  value=""
                  size="sm"
                  className="w-full"
                  disabled={assigning}
                  placeholder={t('assigneeBulkFiltered')}
                  onValueChange={(v) => {
                    if (!v) return;
                    void bulkAssignFiltered(v === '__unassigned__' ? null : v);
                  }}
                  options={[
                    { value: '__unassigned__', label: t('assigneeUnassigned') },
                    ...assignees.map((a) => ({ value: a.id, label: a.displayName })),
                  ]}
                />
              </div>
            )}
          </div>
        </div>
      </Card>

      {actionError && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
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
          <div className="md:hidden flex items-center justify-between gap-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-1.5">
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileTab('test')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileTab === 'test'
                    ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t('runnerTabTest')}
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('list')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                  mobileTab === 'list'
                    ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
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
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
                aria-label={t('prevShort')}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono font-medium text-slate-600 dark:text-slate-400 px-1.5">
                {curIdx >= 0 ? `${curIdx + 1}/${filteredItems.length}` : `0/${filteredItems.length}`}
              </span>
              <button
                type="button"
                disabled={!nextItem}
                onClick={() => nextItem && selectItem(nextItem)}
                className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 cursor-pointer"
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
              className={`w-full text-left p-3 rounded-2xl border transition-colors cursor-pointer ${
                selectedItem?.id === it.id
                  ? 'bg-[#007AFF]/[0.09] dark:bg-[#0A84FF]/[0.15] border-[#007AFF]/50 dark:border-[#0A84FF]/60 shadow-[0_1px_2px_rgba(0,122,255,0.12)]'
                  : 'bg-[var(--surface-card)] border-black/[0.08] dark:border-white/[0.10] hover:border-black/[0.18] dark:hover:border-white/[0.20]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-mono text-xs font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                  {it.snapshot.code}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {it.resultSource === 'automation' && (
                    <span
                      title={t('resultSourceAuto')}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold"
                    >
                      <Bot className="w-2.5 h-2.5" />
                      <span>{t('resultSourceAuto')}</span>
                    </span>
                  )}
                  {it.resultSource === 'manual' && (
                    <span
                      title={t('resultSourceManual')}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-medium"
                    >
                      <User className="w-2.5 h-2.5" />
                      <span>{t('resultSourceManual')}</span>
                    </span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      STATUS_STYLE[it.status]
                    }`}
                  >
                    {t(it.status)}
                  </span>
                </div>
              </div>
              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 line-clamp-2">
                {it.snapshot.title}
              </div>
              {it.assignedToName && (
                <div className="mt-1.5 flex items-center gap-1">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-medium max-w-[160px]">
                    <User className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{it.assignedToName}</span>
                  </span>
                </div>
              )}
            </button>
          ))}
        </div>

        {selectedItem && (
        <Card
          className={`${
            mobileTab === 'test' ? 'block' : 'hidden'
          } md:block md:col-span-8 p-4 sm:p-5 space-y-4 uikit-card`}
        >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[#007AFF] dark:text-[#0A84FF]">
                    {selectedItem.snapshot.code}
                  </span>
                  <span
                    className={`text-xs font-medium px-2 py-0.5 rounded ${
                      STATUS_STYLE[selectedItem.status]
                    }`}
                  >
                    {t(selectedItem.status)}
                  </span>
                  {selectedItem.resultSource === 'automation' && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30">
                      <Bot className="w-3 h-3" />
                      <span>{t('resultSourceAuto')}</span>
                    </span>
                  )}
                  {selectedItem.resultSource === 'manual' && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      <User className="w-3 h-3" />
                      <span>{t('resultSourceManual')}</span>
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
                  {selectedItem.snapshot.title}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 max-w-full">
                {editable && assignees.length > 0 ? (
                  <>
                    <div className="w-44 max-w-full">
                      <AppSelect
                        value={selectedItem.assignedTo ?? '__unassigned__'}
                        size="sm"
                        className="w-full"
                        disabled={assigning}
                        onValueChange={(v) =>
                          void assignSingleItem(
                            selectedItem,
                            v === '__unassigned__' ? null : v,
                          )
                        }
                        options={[
                          { value: '__unassigned__', label: t('assigneeUnassigned') },
                          ...assignees.map((a) => ({ value: a.id, label: a.displayName })),
                        ]}
                      />
                    </div>
                    {selectedItem.assignedTo !== user.id && (
                      <button
                        type="button"
                        disabled={assigning}
                        onClick={() => void assignSingleItem(selectedItem, user.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                      >
                        {t('assigneeTakeSelf')}
                      </button>
                    )}
                  </>
                ) : selectedItem.assignedToName ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <User className="w-3 h-3" />
                    <span>{selectedItem.assignedToName}</span>
                  </span>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/runs/${run.id}?item=${selectedItem.id}`;
                    void navigator.clipboard?.writeText(url);
                    setCopiedItemLink(true);
                    setTimeout(() => setCopiedItemLink(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {copiedItemLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copiedItemLink ? t('linkCopied') : t('copyLink')}</span>
                </button>

                {nextUntestedItem && (
                  <button
                    type="button"
                    onClick={() => {
                      if (filter !== 'all' && filter !== 'untested') {
                        setFilter('all');
                      }
                      selectItem(nextUntestedItem);
                    }}
                    className="px-3 py-1.5 rounded-[10px] border border-[#007AFF]/25 dark:border-[#0A84FF]/35 bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[#007AFF] dark:text-[#0A84FF] text-xs font-semibold hover:bg-[#007AFF]/20 dark:hover:bg-[#0A84FF]/28 cursor-pointer shrink-0 transition-colors"
                  >
                    <span className="sm:hidden">{t('nextShort')}</span>
                    <span className="hidden sm:inline">{t('nextUntested')}</span>
                  </button>
                )}
              </div>
            </div>
            {selectedItem.snapshot.preconditions && (
              <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <span className="font-semibold">{t('preconditions')}: </span>
                {selectedItem.snapshot.preconditions}
              </div>
            )}

            {/* Last Automation Run (CI) */}
            {selectedItem.lastAutomation && (() => {
              const la = selectedItem.lastAutomation;
              const hasTrace = Boolean(la.errorMessage || la.stackTrace);
              return (
                <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-950/30 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <Bot className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                      <span className="font-semibold text-indigo-950 dark:text-indigo-200">
                        {t('runnerLastAutoTitle')}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-300 uppercase">
                        {la.ciProvider}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                          la.status === 'passed' || la.status === 'flaky'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : la.status === 'skipped'
                              ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                      >
                        {la.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {la.buildUrl && (
                        <a
                          href={la.buildUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-500/15"
                        >
                          <span>{t('automationOpenBuild')}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate(`/projects/${run.projectId}/automation`)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <span>{t('runnerOpenAutoRun')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{la.runTitle}</span>
                    {la.branch && <span>{la.branch}</span>}
                    {la.commitSha && <span className="font-mono">{la.commitSha.slice(0, 7)}</span>}
                    <span>{la.durationMs}ms</span>
                    {la.retryCount > 0 && (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        {t('automationRetries')}: {la.retryCount}
                      </span>
                    )}
                  </div>

                  {hasTrace && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setExpandedAutoTrace((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400 hover:text-rose-900 dark:hover:text-rose-300 cursor-pointer"
                      >
                        {expandedAutoTrace ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5" />
                        )}
                        <span>{t('automationStackTrace')}</span>
                      </button>
                      {expandedAutoTrace && (
                        <pre className="mt-1.5 p-2.5 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-800 text-rose-200 font-mono text-[11px] overflow-x-auto max-h-56 overflow-y-auto whitespace-pre-wrap break-words">
                          {[la.errorMessage, la.stackTrace].filter(Boolean).join('\n\n')}
                        </pre>
                      )}
                    </div>
                  )}

                  {la.attachments.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
                        <ImageIcon className="w-3 h-3" />
                        <span>{t('automationScreenshots')}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {la.attachments.map((att) => {
                          const url = api.automationAttachmentUrl(att.id);
                          return (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => setAutoLightboxUrl({ url, name: att.fileName })}
                              className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-400 cursor-pointer"
                            >
                              <img
                                src={url}
                                alt={att.fileName}
                                className="h-16 w-28 object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Touch-friendly status buttons */}
            {canInteractiveMark && (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                  {(['passed', 'failed', 'blocked', 'skipped'] as const).map((st, idx) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => updateStatus(selectedItem, st)}
                      className={`py-2.5 px-3 rounded-xl text-sm font-semibold border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                        selectedItem.status === st
                          ? 'ring-2 ring-[#007AFF] dark:ring-[#0A84FF] border-transparent ' + STATUS_STYLE[st]
                          : 'bg-[var(--surface-card)] border-black/[0.08] dark:border-white/[0.10] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                      }`}
                    >
                      <span>{t(st)}</span>
                      <kbd className="hidden lg:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-black/5 dark:bg-white/10 border border-black/10 dark:border-white/15 text-slate-500 dark:text-slate-400">
                        {idx + 1}
                      </kbd>
                    </button>
                  ))}
                </div>
                <div className="hidden lg:block text-[11px] text-slate-400 dark:text-slate-500">
                  {t('runnerHotkeysHint')}
                </div>
              </div>
            )}

            {/* Case steps */}
            {selectedItem.snapshot.kind === 'case' &&
              selectedItem.snapshot.steps.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('steps')}
                  </div>
                  {selectedItem.snapshot.steps.map((s, idx) => (
                    <div
                      key={s.id}
                      className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm space-y-1"
                    >
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {idx + 1}. {s.action}
                      </div>
                      {s.expectedResult && (
                        <div className="text-xs text-slate-600 dark:text-slate-400">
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
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {t('checklistItems')}
                  </div>
                  {selectedItem.snapshot.checklistItems.map((ci, ciIdx) => {
                    const subStatus =
                      selectedItem.itemResults.find((r) => r.itemId === ci.id)?.status ??
                      'untested';
                    const isPassed = subStatus === 'passed';
                    const hasHint = Boolean(ci.expectedHint?.trim());
                    const isHintExpanded = expandedChecklistIds.has(ci.id);
                    const isFocused = focusedChecklistIdx === ciIdx;
                    return (
                      <div
                        key={ci.id}
                        data-checklist-idx={ciIdx}
                        onClick={() => setFocusedChecklistIdx(ciIdx)}
                        className={`p-3 rounded-xl bg-black/[0.025] dark:bg-white/[0.04] border flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 transition-colors scroll-mt-24 scroll-mb-24 ${
                          isFocused
                            ? 'ring-2 ring-[#007AFF] dark:ring-[#0A84FF] border-[#007AFF]/60 dark:border-[#0A84FF]/60'
                            : 'border-black/[0.08] dark:border-white/[0.10]'
                        }`}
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
                                  : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600 text-slate-300 dark:text-slate-600 hover:border-emerald-400 hover:text-emerald-500'
                              }`}
                            >
                              <Check className="w-6 h-6 stroke-[2.5]" />
                            </button>
                          )}
                          <div className="min-w-0 flex-1 pt-0.5">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              {ci.section && (
                                <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 uppercase">
                                  [{ci.section}]
                                </span>
                              )}
                              {hasHint ? (
                                <button
                                  type="button"
                                  onClick={() => toggleChecklistHint(ci.id)}
                                  className="text-left text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-400 cursor-pointer"
                                >
                                  {ci.title}
                                </button>
                              ) : (
                                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{ci.title}</span>
                              )}
                              {hasHint && (
                                <button
                                  type="button"
                                  onClick={() => toggleChecklistHint(ci.id)}
                                  aria-expanded={isHintExpanded}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer"
                                >
                                  <span>{isHintExpanded ? t('detailsHide') : t('detailsShow')}</span>
                                  <ChevronDown
                                    className={`w-3 h-3 transition-transform ${isHintExpanded ? 'rotate-180' : ''}`}
                                  />
                                </button>
                              )}
                            </div>
                            {hasHint && isHintExpanded && (
                              <div className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 pt-1.5 border-t border-slate-200/80 dark:border-slate-700/80 whitespace-pre-wrap break-words">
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
                                onClick={() =>
                                  updateChecklistSubItem(
                                    selectedItem,
                                    ci.id,
                                    subStatus === st ? 'untested' : st,
                                  )
                                }
                                className={`min-h-[40px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg text-xs font-medium border cursor-pointer text-center ${
                                  subStatus === st
                                    ? STATUS_STYLE[st] + ' border-current'
                                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {st === 'failed'
                                  ? t('checkFailShort')
                                  : st === 'blocked'
                                    ? t('checkBlockShort')
                                    : t('checkSkipShort')}
                              </button>
                            ))}
                            {canWrite && integrations.length > 0 && (
                              <button
                                type="button"
                                title={t('bugCreateForChecklistItem')}
                                onClick={() => openBugModal(selectedItem, ci)}
                                className="hidden sm:inline-flex items-center justify-center h-9 w-9 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
                              >
                                <Bug className="w-3.5 h-3.5" />
                              </button>
                            )}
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
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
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
                    className="min-h-[40px] sm:min-h-0 px-3.5 py-2 sm:py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-medium hover:bg-slate-900 dark:hover:bg-slate-600 cursor-pointer"
                  >
                    {t('saveResult')}
                  </button>
                  {notesSaved && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      {t('savedFeedback')}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Attachments */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t('attachments')}
                </div>
                {editable && (
                  <label className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-0 px-3 sm:px-2.5 py-2 sm:py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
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
                        className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2"
                      >
                        <a
                          href={att.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-2 min-w-0 flex-1 hover:text-indigo-700 dark:hover:text-indigo-400"
                        >
                          {isImage ? (
                            <img
                              src={att.url}
                              alt={att.fileName}
                              className="w-10 h-10 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                            />
                          ) : (
                            <span className="w-10 h-10 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 text-slate-500 dark:text-slate-400">
                              <FileText className="w-4 h-4" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                              {att.fileName}
                            </div>
                            <div className="text-[11px] text-slate-400 dark:text-slate-500">
                              {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
                            </div>
                          </div>
                        </a>
                        {editable && (
                          <button
                            type="button"
                            onClick={() => setConfirmAttachmentId(att.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer shrink-0"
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
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {t('linkedIssues')}
                </div>
                {editable && integrations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openBugModal(selectedItem)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-500/25 cursor-pointer"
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
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-xs"
                    >
                      <Link2 className="w-3 h-3 text-slate-500 dark:text-slate-400" />
                      <span className="uppercase text-[10px] text-slate-500 dark:text-slate-400">{link.provider}</span>
                      {link.externalUrl ? (
                        <a
                          href={link.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-indigo-700 dark:text-indigo-300 hover:underline"
                        >
                          {link.externalKey}
                        </a>
                      ) : (
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{link.externalKey}</span>
                      )}
                      {link.cachedStatus && (
                        <span className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-[10px] font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {link.cachedStatus}
                        </span>
                      )}
                      {editable && (link.provider === 'youtrack' || link.provider === 'jira') && (
                        <button
                          type="button"
                          title={t('syncStatus')}
                          onClick={() => handleSyncIssue(link.id)}
                          className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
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
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 text-[10px] font-medium cursor-pointer"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            <span>{t('pushStatusBtn')}</span>
                          </button>
                        )}
                      {editable && (
                        <button
                          type="button"
                          onClick={() => setConfirmIssueId(link.id)}
                          className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {statusFeedback && (
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs">
                  {statusFeedback}
                </div>
              )}

              {statusLinkId && (
                <form
                  onSubmit={(e) => handlePushIssueStatus(e, statusLinkId)}
                  className="p-3 rounded-lg bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                      {t('pushStatusTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setStatusLinkId(null)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    <Input
                      type="text"
                      uiSize="sm"
                      required
                      value={targetRemoteStatus}
                      onChange={(e) => setTargetRemoteStatus(e.target.value)}
                      placeholder={t('pushStatusTarget')}
                      className="flex-1 min-w-[180px] text-xs"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="xs"
                      disabled={pushingStatus}
                    >
                      {pushingStatus ? '...' : t('pushStatusSubmit')}
                    </Button>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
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
                      className="w-32 shrink-0"
                    />
                    <Input
                      type="text"
                      uiSize="sm"
                      value={issueKey}
                      onChange={(e) => setIssueKey(e.target.value)}
                      placeholder={t('issueKeyShortPlaceholder')}
                      className="min-h-[40px] sm:min-h-0 text-xs flex-1 min-w-0 sm:w-36 sm:flex-none"
                    />
                  </div>
                  <div className="flex gap-2 flex-1 min-w-0">
                    <Input
                      type="url"
                      uiSize="sm"
                      value={issueUrl}
                      onChange={(e) => setIssueUrl(e.target.value)}
                      placeholder={t('issueUrlPlaceholder')}
                      className="min-h-[40px] sm:min-h-0 text-xs flex-1 min-w-0"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    >
                      {t('addIssue')}
                    </button>
                  </div>
                </form>
              )}
              {editable && integrations.length === 0 && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('noIntegrationHint')}{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('/settings')}
                    className="text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {t('settings')}
                  </button>
                </p>
              )}
            </div>
          </Card>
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

      {selectedItem && (
        <Dialog
          open={bugModalOpen}
          onOpenChange={setBugModalOpen}
          title={t('createBugTitle')}
          maxWidthClass="max-w-xl"
        >
          <div className="space-y-4">
            {bugError && (
              <div className="p-2.5 rounded bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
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
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('bugTitleLabel')} *
                </label>
                <Input
                  type="text"
                  required
                  value={bugTitle}
                  onChange={(e) => setBugTitle(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('bugBuildLabel')}
                  </label>
                  <Input
                    type="text"
                    uiSize="sm"
                    value={bugBuild}
                    placeholder={t('bugBuildPlaceholder')}
                    onChange={(e) => {
                      const next = e.target.value;
                      setBugBuild(next);
                      window.localStorage.setItem(`testfed_run_build_${runId}`, next);
                      setBugDesc((prev) => syncBugContextLine(prev, 'Build', next));
                    }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('bugEnvLabel')}
                  </label>
                  <Input
                    type="text"
                    uiSize="sm"
                    value={bugEnv}
                    placeholder={t('bugEnvPlaceholder')}
                    onChange={(e) => {
                      const next = e.target.value;
                      setBugEnv(next);
                      setBugDesc((prev) => syncBugContextLine(prev, 'Environment', next));
                    }}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('bugDescLabel')}
                </label>
                <AutoTextarea
                  minHeightPx={110}
                  maxHeightPx={220}
                  value={bugDesc}
                  onChange={(e) => setBugDesc(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t('bugCustomFieldsTitle')}
                  </span>
                </div>

                {bugFieldsLoading && (
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('bugLoadingFields')}
                  </div>
                )}

                {bugCustomFields.map((cf, idx) => {
                  const meta = bugFieldsMeta.find(
                    (m) => m.name.toLowerCase() === cf.name.toLowerCase(),
                  );
                  const isMulti = Boolean(meta && meta.type.startsWith('multi_'));
                  const selectedMulti = isMulti
                    ? cf.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : [];
                  const isHighlighted = lastAddedFieldIdx === idx;

                  if (meta) {
                    const fieldPlaceholder =
                      meta.type === 'period'
                        ? t('bugEstimationPlaceholder')
                        : meta.type === 'date'
                          ? t('bugDatePlaceholder')
                          : t('bugCustomFieldValue');
                    return (
                      <div
                        key={idx}
                        data-bug-field-idx={idx}
                        className={`p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border space-y-1.5 transition-all ${
                          isHighlighted
                            ? 'border-indigo-500 ring-2 ring-indigo-500/40'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            className="text-xs font-medium text-slate-800 dark:text-slate-200"
                            title={meta.required ? t('bugRequiredFieldHint') : undefined}
                          >
                            {meta.name}
                            {meta.required && <span className="text-rose-500 ml-0.5">*</span>}
                          </label>
                          {!meta.required && (
                            <button
                              type="button"
                              onClick={() =>
                                setBugCustomFields((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="p-0.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {meta.options.length > 0 ? (
                          isMulti ? (
                            <div className="space-y-1">
                              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                {meta.options.map((opt) => {
                                  const active = selectedMulti.includes(opt);
                                  return (
                                    <button
                                      key={opt}
                                      type="button"
                                      onClick={() => {
                                        const next = active
                                          ? selectedMulti.filter((x) => x !== opt)
                                          : [...selectedMulti, opt];
                                        setBugCustomFields((prev) =>
                                          prev.map((row, i) =>
                                            i === idx ? { ...row, value: next.join(', ') } : row,
                                          ),
                                        );
                                      }}
                                      className={`px-2 py-0.5 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                                        active
                                          ? 'bg-indigo-600 border-indigo-600 text-white'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
                                      }`}
                                    >
                                      {opt}
                                    </button>
                                  );
                                })}
                              </div>
                              <p className="text-[11px] text-slate-400">{t('bugMultiSelectHint')}</p>
                            </div>
                          ) : (
                            <AppSelect
                              size="sm"
                              value={cf.value}
                              onValueChange={(val) =>
                                setBugCustomFields((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, value: val } : row)),
                                )
                              }
                              options={[
                                { value: '', label: t('bugSelectPlaceholder') },
                                ...meta.options.map((opt) => ({ value: opt, label: opt })),
                              ]}
                              className="w-full"
                            />
                          )
                        ) : (
                          <Input
                            type="text"
                            uiSize="sm"
                            required={meta.required}
                            value={cf.value}
                            placeholder={fieldPlaceholder}
                            onChange={(e) =>
                              setBugCustomFields((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, value: e.target.value } : row,
                                ),
                              )
                            }
                          />
                        )}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={idx}
                      data-bug-field-idx={idx}
                      className={`grid grid-cols-12 gap-1.5 items-center p-1.5 rounded-lg transition-all ${
                        isHighlighted ? 'ring-2 ring-indigo-500/40 bg-indigo-50/30 dark:bg-indigo-500/10' : ''
                      }`}
                    >
                      <Input
                        type="text"
                        uiSize="sm"
                        value={cf.name}
                        placeholder={t('bugCustomFieldName')}
                        onChange={(e) =>
                          setBugCustomFields((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, name: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-4 text-xs"
                      />
                      <Input
                        type="text"
                        uiSize="sm"
                        value={cf.value}
                        placeholder={t('bugCustomFieldValue')}
                        onChange={(e) =>
                          setBugCustomFields((prev) =>
                            prev.map((row, i) =>
                              i === idx ? { ...row, value: e.target.value } : row,
                            ),
                          )
                        }
                        className="col-span-5 text-xs"
                      />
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
                          { value: 'multi_enum', label: 'Multi' },
                          { value: 'state', label: 'State' },
                          { value: 'owned', label: 'Owned' },
                          { value: 'user', label: 'User' },
                          { value: 'text', label: 'Text' },
                        ]}
                        className="col-span-2"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setBugCustomFields((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="col-span-1 p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}

                <AppSelect
                  size="sm"
                  value=""
                  onValueChange={(val) => {
                    if (!val) return;
                    const newIdx = bugCustomFields.length;
                    if (val === '__custom__') {
                      setBugCustomFields((prev) => [...prev, { name: '', value: '', type: 'enum' }]);
                    } else {
                      const chosen = bugFieldsMeta.find((m) => m.name === val);
                      if (!chosen) return;
                      setBugCustomFields((prev) => [
                        ...prev,
                        {
                          name: chosen.name,
                          value: '',
                          type: chosen.type,
                          ...(chosen.rawType ? { rawType: chosen.rawType } : {}),
                        },
                      ]);
                    }
                    setLastAddedFieldIdx(newIdx);
                    setTimeout(() => {
                      document
                        .querySelector(`[data-bug-field-idx="${newIdx}"]`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 40);
                    setTimeout(() => setLastAddedFieldIdx((cur) => (cur === newIdx ? null : cur)), 1500);
                  }}
                  options={[
                    { value: '', label: t('bugAddOptionalFieldPlaceholder') },
                    ...bugFieldsMeta
                      .filter(
                        (m) =>
                          !bugCustomFields.some(
                            (cf) => cf.name.toLowerCase() === m.name.toLowerCase(),
                          ),
                      )
                      .map((m) => ({ value: m.name, label: m.name })),
                    { value: '__custom__', label: t('bugAddCustomFieldOption') },
                  ]}
                  className="w-full"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setBugModalOpen(false)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  disabled={bugSubmitting}
                >
                  {bugSubmitting ? '...' : t('createBugBtn')}
                </Button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
      {shareModalOpen && (
        <Dialog
          open={shareModalOpen}
          onOpenChange={setShareModalOpen}
          title={t('shareReportTitle')}
          description={t('shareReportDesc')}
          maxWidthClass="max-w-lg"
        >
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCreatingShare(true);
                try {
                  const expiresInDays =
                    shareExpiry === 'never' ? null : Number(shareExpiry);
                  const res = await api.createRunShare(runId, {
                    label: shareLabel.trim() || null,
                    expiresInDays,
                  });
                  setShares((prev) => [res.share, ...prev]);
                  setShareLabel('');
                } finally {
                  setCreatingShare(false);
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
            >
              <div className="sm:col-span-6">
                <Input
                  uiSize="sm"
                  value={shareLabel}
                  onChange={(e) => setShareLabel(e.target.value)}
                  placeholder={t('shareReportLabelPlaceholder')}
                />
              </div>
              <div className="sm:col-span-3">
                <AppSelect
                  size="sm"
                  className="w-full"
                  value={shareExpiry}
                  onValueChange={(v) => setShareExpiry(v as 'never' | '7' | '30')}
                  options={[
                    { value: '7', label: t('shareReportExpiry7d') },
                    { value: '30', label: t('shareReportExpiry30d') },
                    { value: 'never', label: t('shareReportExpiryNever') },
                  ]}
                />
              </div>
              <div className="sm:col-span-3">
                <Button
                  type="submit"
                  size="sm"
                  variant="primary"
                  disabled={creatingShare}
                  className="w-full whitespace-nowrap"
                >
                  {t('shareReportCreateBtn')}
                </Button>
              </div>
            </form>

            {shares.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                {t('shareReportEmpty')}
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {shares.map((s) => {
                  const fullUrl = `${window.location.origin}${s.sharePath}`;
                  return (
                    <div
                      key={s.id}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        {s.label && (
                          <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {s.label}
                          </div>
                        )}
                        <a
                          href={s.sharePath}
                          target="_blank"
                          rel="noreferrer"
                          className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline block truncate"
                        >
                          {fullUrl}
                        </a>
                        {s.expiresAt && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {t('shareReportExpires')}: {new Date(s.expiresAt).toLocaleDateString()}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            void navigator.clipboard?.writeText(fullUrl);
                            setCopiedShareId(s.id);
                            setTimeout(() => setCopiedShareId(null), 2000);
                          }}
                        >
                          {copiedShareId === s.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedShareId === s.id ? t('linkCopied') : t('copyLink')}</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={async () => {
                            await api.revokeRunShare(runId, s.id);
                            setShares((prev) => prev.filter((item) => item.id !== s.id));
                          }}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}

                <AppSelect
                  size="sm"
                  value=""
                  onValueChange={(val) => {
                    if (!val) return;
                    const newIdx = bugCustomFields.length;
                    if (val === '__custom__') {
                      setBugCustomFields((prev) => [...prev, { name: '', value: '', type: 'enum' }]);
                    } else {
                      const chosen = bugFieldsMeta.find((m) => m.name === val);
                      if (!chosen) return;
                      setBugCustomFields((prev) => [
                        ...prev,
                        {
                          name: chosen.name,
                          value: '',
                          type: chosen.type,
                          ...(chosen.rawType ? { rawType: chosen.rawType } : {}),
                        },
                      ]);
                    }
                    setLastAddedFieldIdx(newIdx);
                    setTimeout(() => {
                      document
                        .querySelector(`[data-bug-field-idx="${newIdx}"]`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }, 40);
                    setTimeout(() => setLastAddedFieldIdx((cur) => (cur === newIdx ? null : cur)), 1500);
                  }}
                  options={[
                    { value: '', label: t('bugAddOptionalFieldPlaceholder') },
                    ...bugFieldsMeta
                      .filter(
                        (m) =>
                          !bugCustomFields.some(
                            (cf) => cf.name.toLowerCase() === m.name.toLowerCase(),
                          ),
                      )
                      .map((m) => ({ value: m.name, label: m.name })),
                    { value: '__custom__', label: t('bugAddCustomFieldOption') },
                  ]}
                  className="w-full"
                />
              </div>
            )}
          </div>
        </Dialog>
      )}

      {autoLightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 dark:bg-black/80 flex items-center justify-center p-4"
          onClick={() => setAutoLightboxUrl(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl max-h-[90vh] overflow-auto p-3 space-y-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                {autoLightboxUrl.name}
              </span>
              <button
                type="button"
                onClick={() => setAutoLightboxUrl(null)}
                className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={autoLightboxUrl.url} alt={autoLightboxUrl.name} className="max-w-full rounded" />
          </div>
        </div>
      )}
    </div>
  );
}
