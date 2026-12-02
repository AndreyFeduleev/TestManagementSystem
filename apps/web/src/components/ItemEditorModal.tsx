import React, { useState } from 'react';
import { ArrowDown, ArrowUp, FileText, GripVertical, History, Paperclip, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { api, fileToBase64 } from '../api';
import { useI18n } from '../i18n';
import { ConfirmModal } from './ConfirmModal';
import type {
  Attachment,
  AutomationStatus,
  Priority,
  Suite,
  TestItemDetail,
  TestItemKind,
  TestItemRevision,
  TestItemStatus,
} from '../types';

interface ItemEditorModalProps {
  projectId: string;
  suites: Suite[];
  initialKind: TestItemKind;
  initialSuiteId: string | null;
  editingItem: TestItemDetail | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ItemEditorModal({
  projectId,
  suites,
  initialKind,
  initialSuiteId,
  editingItem,
  onClose,
  onSaved,
}: ItemEditorModalProps) {
  const { t, tPriority, tItemStatus, tAutomation } = useI18n();
  const kind: TestItemKind = editingItem ? editingItem.kind : initialKind;

  const [title, setTitle] = useState(editingItem?.title ?? '');
  const [suiteId, setSuiteId] = useState<string>(
    editingItem ? (editingItem.suiteId ?? '') : (initialSuiteId ?? ''),
  );
  const [priority, setPriority] = useState<Priority>(editingItem?.priority ?? 'medium');
  const [status, setStatus] = useState<TestItemStatus>(editingItem?.status ?? 'active');
  const [automationStatus, setAutomationStatus] = useState<AutomationStatus>(
    editingItem?.automationStatus ?? 'manual',
  );
  const [tagsText, setTagsText] = useState(editingItem?.tags.join(', ') ?? '');
  const [preconditions, setPreconditions] = useState(editingItem?.preconditions ?? '');
  const [description, setDescription] = useState(editingItem?.description ?? '');

  const [steps, setSteps] = useState<{ action: string; expectedResult: string }[]>(
    editingItem?.steps.length
      ? editingItem.steps.map((s) => ({ action: s.action, expectedResult: s.expectedResult }))
      : [{ action: '', expectedResult: '' }],
  );

  const [checklistItems, setChecklistItems] = useState<
    { section: string; title: string; expectedHint: string }[]
  >(
    editingItem?.checklistItems.length
      ? editingItem.checklistItems.map((c) => ({
          section: c.section ?? '',
          title: c.title,
          expectedHint: c.expectedHint ?? '',
        }))
      : [{ section: '', title: '', expectedHint: '' }],
  );

  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>(
    editingItem?.attachments ?? [],
  );
  const [uploadingFile, setUploadingFile] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'history'>('editor');
  const [revisions, setRevisions] = useState<TestItemRevision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<TestItemRevision | null>(null);
  const [restoring, setRestoring] = useState(false);

  const loadRevisions = async () => {
    if (!editingItem) return;
    setRevisionsLoading(true);
    setError(null);
    try {
      const res = await api.listItemRevisions(editingItem.id);
      setRevisions(res.revisions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load revisions');
    } finally {
      setRevisionsLoading(false);
    }
  };

  const handleTabSwitch = (tab: 'editor' | 'history') => {
    setActiveTab(tab);
    if (tab === 'history') {
      void loadRevisions();
    }
  };

  const handleConfirmRestore = async () => {
    if (!editingItem || !restoreTarget) return;
    setRestoring(true);
    setError(null);
    try {
      await api.restoreItemRevision(editingItem.id, restoreTarget.id);
      setRestoreTarget(null);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore revision');
    } finally {
      setRestoring(false);
    }
  };

  const describeDiff = (cur: TestItemRevision, prev?: TestItemRevision): string[] => {
    if (!prev) return [];
    const diffs: string[] = [];
    if (cur.snapshot.title !== prev.snapshot.title) diffs.push(t('title'));
    if (cur.snapshot.priority !== prev.snapshot.priority) diffs.push(t('priority'));
    if (cur.snapshot.status !== prev.snapshot.status) diffs.push(t('status'));
    if (cur.snapshot.automationStatus !== prev.snapshot.automationStatus) diffs.push(t('automation'));
    if ((cur.snapshot.description ?? '') !== (prev.snapshot.description ?? ''))
      diffs.push(t('projectDesc'));
    if ((cur.snapshot.preconditions ?? '') !== (prev.snapshot.preconditions ?? ''))
      diffs.push(t('preconditions'));
    if (cur.snapshot.suiteId !== prev.snapshot.suiteId) diffs.push(t('suite'));
    if (JSON.stringify(cur.snapshot.tags) !== JSON.stringify(prev.snapshot.tags))
      diffs.push(t('tagsLabel'));
    if (JSON.stringify(cur.snapshot.steps) !== JSON.stringify(prev.snapshot.steps))
      diffs.push(t('revisionStepsCount'));
    if (
      JSON.stringify(cur.snapshot.checklistItems) !==
      JSON.stringify(prev.snapshot.checklistItems)
    ) {
      diffs.push(t('revisionChecklistCount'));
    }
    return diffs;
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editingItem) return;
    setUploadingFile(true);
    setError(null);
    try {
      const dataBase64 = await fileToBase64(file);
      const res = await api.uploadItemAttachment(editingItem.id, {
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64,
      });
      setAttachments((prev) => [...prev, res.attachment]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    setError(null);
    try {
      await api.deleteAttachment(attachmentId);
      setAttachments((prev) => prev.filter((a) => a.id !== attachmentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const [dragHandleActiveIdx, setDragHandleActiveIdx] = useState<number | null>(null);
  const [dragSourceIdx, setDragSourceIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const reorderList = <T,>(list: T[], from: number, to: number): T[] => {
    if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) {
      return list;
    }
    const next = [...list];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved!);
    return next;
  };

  const moveStep = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= steps.length) return;
    setSteps(reorderList(steps, index, target));
  };

  const moveChecklistItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= checklistItems.length) return;
    setChecklistItems(reorderList(checklistItems, index, target));
  };

  const applyBulkPaste = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return;

    const cleanExisting = checklistItems.filter((c) => c.title.trim().length > 0);
    setChecklistItems([
      ...cleanExisting,
      ...lines.map((line) => ({ section: '', title: line, expectedHint: '' })),
    ]);
    setBulkText('');
    setBulkOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean);

      const cleanSteps = steps
        .filter((s) => s.action.trim().length > 0)
        .map((s) => ({ action: s.action.trim(), expectedResult: s.expectedResult.trim() }));

      const cleanChecklist = checklistItems
        .filter((c) => c.title.trim().length > 0)
        .map((c) => ({
          section: c.section.trim() || null,
          title: c.title.trim(),
          expectedHint: c.expectedHint.trim() || null,
        }));

      if (editingItem) {
        await api.updateItem(editingItem.id, {
          suiteId: suiteId || null,
          title: title.trim(),
          description: description.trim() || null,
          preconditions: preconditions.trim() || null,
          priority,
          status,
          automationStatus,
          tags,
          ...(kind === 'case' ? { steps: cleanSteps } : { checklistItems: cleanChecklist }),
        });
      } else {
        await api.createItem(projectId, {
          suiteId: suiteId || null,
          kind,
          title: title.trim(),
          description: description.trim() || null,
          preconditions: preconditions.trim() || null,
          priority,
          status,
          automationStatus,
          tags,
          ...(kind === 'case' ? { steps: cleanSteps } : { checklistItems: cleanChecklist }),
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  const modalTitle = editingItem
    ? kind === 'case'
      ? `${t('editCase')} (${editingItem.code})`
      : `${t('editChecklist')} (${editingItem.code})`
    : kind === 'case'
      ? t('createCase')
      : t('createChecklist');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-3xl max-h-[92vh] flex flex-col">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">{modalTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {editingItem && (
          <div className="px-4 sm:px-6 pt-2.5 border-b border-slate-200 flex gap-2 bg-slate-50/70">
            <button
              type="button"
              onClick={() => handleTabSwitch('editor')}
              className={`px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 cursor-pointer ${
                activeTab === 'editor'
                  ? 'border-indigo-600 text-indigo-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('tabEditor')}
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('history')}
              className={`px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'border-indigo-600 text-indigo-700 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>{t('tabHistory')}</span>
            </button>
          </div>
        )}

        {activeTab === 'history' && editingItem ? (
          <div className="p-4 sm:p-6 overflow-y-auto space-y-3">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {error}
              </div>
            )}
            {revisionsLoading ? (
              <div className="py-8 text-center text-sm text-slate-500">...</div>
            ) : revisions.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500">
                {t('revisionHistoryEmpty')}
              </div>
            ) : (
              revisions.map((rev, idx) => {
                const isCurrent = idx === 0;
                const prev = revisions[idx + 1];
                const diffs = describeDiff(rev, prev);
                const changeLabel =
                  rev.changeType === 'created'
                    ? t('revisionCreated')
                    : rev.changeType === 'restored'
                      ? t('revisionRestored')
                      : rev.changeType === 'imported'
                        ? t('revisionImported')
                        : t('revisionUpdated');

                return (
                  <div
                    key={rev.id}
                    className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/60 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded bg-slate-200 font-mono font-semibold text-slate-800">
                          v{rev.version}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
                          {changeLabel}
                        </span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">
                            {t('revisionCurrentBadge')}
                          </span>
                        )}
                        <span className="text-slate-500">
                          {rev.authorName ?? 'System'} · {new Date(rev.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => setRestoreTarget(rev)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{t('revisionRestoreBtn')}</span>
                        </button>
                      )}
                    </div>

                    <div className="text-sm font-medium text-slate-900">{rev.snapshot.title}</div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                      <span>{tPriority(rev.snapshot.priority)}</span>
                      <span>·</span>
                      <span>{tItemStatus(rev.snapshot.status)}</span>
                      <span>·</span>
                      <span>
                        {kind === 'case'
                          ? `${t('revisionStepsCount')}: ${rev.snapshot.steps.length}`
                          : `${t('revisionChecklistCount')}: ${rev.snapshot.checklistItems.length}`}
                      </span>
                      {rev.snapshot.tags.length > 0 && (
                        <>
                          <span>·</span>
                          <span>{rev.snapshot.tags.join(', ')}</span>
                        </>
                      )}
                    </div>

                    {prev && (
                      <div className="text-xs text-slate-500">
                        {diffs.length > 0
                          ? `${t('revisionChanges')}: ${diffs.join(', ')}`
                          : t('revisionNoChanges')}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-4 sm:p-6 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t('title')} *</label>
            <input
              type="text"
              required
              placeholder={t('itemTitlePlaceholder')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('suite')}</label>
              <select
                value={suiteId}
                onChange={(e) => setSuiteId(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">{t('rootItems')}</option>
                {suites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('priority')}
              </label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="critical">{tPriority('critical')}</option>
                <option value="high">{tPriority('high')}</option>
                <option value="medium">{tPriority('medium')}</option>
                <option value="low">{tPriority('low')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('status')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TestItemStatus)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="active">{tItemStatus('active')}</option>
                <option value="draft">{tItemStatus('draft')}</option>
                <option value="deprecated">{tItemStatus('deprecated')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('automation')}
              </label>
              <select
                value={automationStatus}
                onChange={(e) => setAutomationStatus(e.target.value as AutomationStatus)}
                className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="manual">{tAutomation('manual')}</option>
                <option value="automated">{tAutomation('automated')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('tagsLabel')}
              </label>
              <input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={t('tagsHint')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectDesc')}
              </label>
              <input
                type="text"
                placeholder={t('itemDescPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {kind === 'case' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('preconditions')}
                </label>
                <textarea
                  rows={2}
                  placeholder={t('preconditionsPlaceholder')}
                  value={preconditions}
                  onChange={(e) => setPreconditions(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                    {t('steps')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSteps([...steps, { action: '', expectedResult: '' }])}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('addStep')}
                  </button>
                </div>

                {steps.map((step, idx) => (
                  <div
                    key={idx}
                    draggable={dragHandleActiveIdx === idx}
                    onDragStart={(e) => {
                      setDragSourceIdx(idx);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', String(idx));
                    }}
                    onDragOver={(e) => {
                      if (dragSourceIdx === null) return;
                      e.preventDefault();
                      setDragOverIdx(idx);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragSourceIdx !== null && dragSourceIdx !== idx) {
                        setSteps(reorderList(steps, dragSourceIdx, idx));
                      }
                      setDragSourceIdx(null);
                      setDragOverIdx(null);
                      setDragHandleActiveIdx(null);
                    }}
                    onDragEnd={() => {
                      setDragSourceIdx(null);
                      setDragOverIdx(null);
                      setDragHandleActiveIdx(null);
                    }}
                    className={`p-2.5 rounded-lg border flex flex-col sm:flex-row sm:items-center gap-2 transition-colors ${
                      dragOverIdx === idx && dragSourceIdx !== idx
                        ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-300'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-1 w-11 shrink-0 text-xs font-semibold text-slate-500">
                      <span
                        onMouseDown={() => setDragHandleActiveIdx(idx)}
                        onMouseUp={() => setDragHandleActiveIdx(null)}
                        className="text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <span>#{idx + 1}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        placeholder={t('action')}
                        value={step.action}
                        onChange={(e) => {
                          const next = [...steps];
                          next[idx] = { ...step, action: e.target.value };
                          setSteps(next);
                        }}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        placeholder={t('expectedResult')}
                        value={step.expectedResult}
                        onChange={(e) => {
                          const next = [...steps];
                          next[idx] = { ...step, expectedResult: e.target.value };
                          setSteps(next);
                        }}
                        className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveStep(idx, -1)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveStep(idx, 1)}
                        className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSteps(steps.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {kind === 'checklist' && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t('checklistItems')}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setBulkOpen(!bulkOpen)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
                  >
                    {t('bulkPaste')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setChecklistItems([
                        ...checklistItems,
                        { section: '', title: '', expectedHint: '' },
                      ])
                    }
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('addChecklistItem')}
                  </button>
                </div>
              </div>

              {bulkOpen && (
                <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200 space-y-2">
                  <textarea
                    rows={4}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={t('bulkPastePlaceholder')}
                    className="w-full px-3 py-2 rounded border border-indigo-200 bg-white text-sm"
                  />
                  <button
                    type="button"
                    onClick={applyBulkPaste}
                    className="px-3 py-1.5 rounded-md bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
                  >
                    {t('applyBulkPaste')}
                  </button>
                </div>
              )}

              {checklistItems.map((ci, idx) => (
                <div
                  key={idx}
                  draggable={dragHandleActiveIdx === idx}
                  onDragStart={(e) => {
                    setDragSourceIdx(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', String(idx));
                  }}
                  onDragOver={(e) => {
                    if (dragSourceIdx === null) return;
                    e.preventDefault();
                    setDragOverIdx(idx);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragSourceIdx !== null && dragSourceIdx !== idx) {
                      setChecklistItems(reorderList(checklistItems, dragSourceIdx, idx));
                    }
                    setDragSourceIdx(null);
                    setDragOverIdx(null);
                    setDragHandleActiveIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragSourceIdx(null);
                    setDragOverIdx(null);
                    setDragHandleActiveIdx(null);
                  }}
                  className={`p-2 rounded-lg border grid grid-cols-1 sm:grid-cols-[auto_1fr_2fr_1.2fr_auto] gap-2 items-center transition-colors ${
                    dragOverIdx === idx && dragSourceIdx !== idx
                      ? 'bg-indigo-50 border-indigo-400 ring-2 ring-indigo-300'
                      : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <span
                    onMouseDown={() => setDragHandleActiveIdx(idx)}
                    onMouseUp={() => setDragHandleActiveIdx(null)}
                    className="hidden sm:inline-flex text-slate-400 hover:text-slate-600 cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <input
                      type="text"
                      placeholder={t('section')}
                      value={ci.section}
                      onChange={(e) => {
                        const next = [...checklistItems];
                        next[idx] = { ...ci, section: e.target.value };
                        setChecklistItems(next);
                      }}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <input
                      type="text"
                      placeholder={t('itemTitle')}
                      value={ci.title}
                      onChange={(e) => {
                        const next = [...checklistItems];
                        next[idx] = { ...ci, title: e.target.value };
                        setChecklistItems(next);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setChecklistItems([
                            ...checklistItems,
                            { section: ci.section, title: '', expectedHint: '' },
                          ]);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div>
                    <input
                      type="text"
                      placeholder={t('expectedHint')}
                      value={ci.expectedHint}
                      onChange={(e) => {
                        const next = [...checklistItems];
                        next[idx] = { ...ci, expectedHint: e.target.value };
                        setChecklistItems(next);
                      }}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-sm"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-0.5">
                    <button
                      type="button"
                      onClick={() => moveChecklistItem(idx, -1)}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveChecklistItem(idx, 1)}
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setChecklistItems(checklistItems.filter((_, i) => i !== idx))
                      }
                      className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {editingItem && (
            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  {t('attachments')}
                </span>
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>{uploadingFile ? t('uploading') : t('attachFile')}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,.txt,.log,.json,.csv,.pdf,.zip"
                    disabled={uploadingFile}
                    onChange={handleUploadAttachment}
                    className="hidden"
                  />
                </label>
              </div>
              {attachments.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {attachments.map((att) => (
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
                        {att.mimeType.startsWith('image/') ? (
                          <img
                            src={att.url}
                            alt={att.fileName}
                            className="w-9 h-9 object-cover rounded border border-slate-200 shrink-0 bg-white"
                          />
                        ) : (
                          <FileText className="w-5 h-5 text-slate-500 shrink-0" />
                        )}
                        <span className="text-xs font-medium text-slate-800 truncate">
                          {att.fileName}
                        </span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteAttachment(att.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {saving ? '...' : t('save')}
            </button>
          </div>
        </form>
        )}
      </div>

      {restoreTarget && (
        <ConfirmModal
          open={true}
          title={t('revisionRestoreConfirmTitle')}
          message={`${t('revisionRestoreConfirmMsg')} (v${restoreTarget.version})`}
          confirmLabel={t('revisionRestoreBtn')}
          cancelLabel={t('cancel')}
          danger={false}
          loading={restoring}
          onCancel={() => setRestoreTarget(null)}
          onConfirm={() => void handleConfirmRestore()}
        />
      )}
    </div>
  );
}
