import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileText, GripVertical, History, Layers, Paperclip, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { api, fileToBase64 } from '../api';
import { useI18n } from '../i18n';
import { ConfirmModal } from './ConfirmModal';
import { AppSelect, AutoTextarea, Button, Input } from './ui';
import type {
  Attachment,
  AutomationStatus,
  Priority,
  ProjectCustomField,
  SharedStepSummary,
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
  onDelete?: (item: TestItemDetail) => void;
}

export function ItemEditorModal({
  projectId,
  suites,
  initialKind,
  initialSuiteId,
  editingItem,
  onClose,
  onSaved,
  onDelete,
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

  const [steps, setSteps] = useState<
    { action: string; expectedResult: string; sharedStepId?: string | null }[]
  >(
    editingItem?.steps.length
      ? editingItem.steps.map((s) => ({
          action: s.action,
          expectedResult: s.expectedResult,
          sharedStepId: s.sharedStepId ?? null,
        }))
      : [{ action: '', expectedResult: '', sharedStepId: null }],
  );
  const [sharedSteps, setSharedSteps] = useState<SharedStepSummary[]>([]);
  const [customFieldDefs, setCustomFieldDefs] = useState<ProjectCustomField[]>([]);
  const [customFieldValues, setCustomFieldValues] = useState<
    Record<string, string | boolean>
  >(editingItem?.customFields ?? {});

  useEffect(() => {
    let active = true;
    api
      .listSharedSteps(projectId)
      .then((res) => {
        if (active) setSharedSteps(res.sharedSteps);
      })
      .catch(() => {
        if (active) setSharedSteps([]);
      });
    api
      .listCustomFields(projectId)
      .then((res) => {
        if (active) setCustomFieldDefs(res.fields);
      })
      .catch(() => {
        if (active) setCustomFieldDefs([]);
      });
    return () => {
      active = false;
    };
  }, [projectId]);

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
  const [pendingFiles, setPendingFiles] = useState<
    Array<{ id: string; file: File; previewUrl: string | null }>
  >([]);
  const pendingFilesRef = useRef(pendingFiles);
  pendingFilesRef.current = pendingFiles;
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

  useEffect(() => {
    return () => {
      for (const pf of pendingFilesRef.current) {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
      }
    };
  }, []);

  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      if (!editingItem) {
        const queued = files.map((file) => ({
          id: crypto.randomUUID(),
          file,
          previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
        }));
        setPendingFiles((prev) => [...prev, ...queued]);
        return;
      }

      setUploadingFile(true);
      setError(null);
      try {
        for (const file of files) {
          const dataBase64 = await fileToBase64(file);
          const res = await api.uploadItemAttachment(editingItem.id, {
            fileName: file.name,
            mimeType: file.type || 'application/octet-stream',
            dataBase64,
          });
          setAttachments((prev) => [...prev, res.attachment]);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed');
      } finally {
        setUploadingFile(false);
      }
    },
    [editingItem],
  );

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (files.length > 0) {
      await addFiles(files);
    }
  };

  const handleRemovePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  useEffect(() => {
    if (activeTab !== 'editor' || restoreTarget) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedImages: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) {
            const ext = item.type.split('/')[1] || 'png';
            const named =
              f.name && f.name !== 'image.png'
                ? f
                : new File([f], `screenshot-${Date.now()}.${ext}`, { type: f.type });
            pastedImages.push(named);
          }
        }
      }
      if (pastedImages.length > 0) {
        e.preventDefault();
        void addFiles(pastedImages);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeTab, restoreTarget, addFiles]);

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
        .map((s) => ({
          action: s.action.trim(),
          expectedResult: s.expectedResult.trim(),
          sharedStepId: s.sharedStepId ?? null,
        }));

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
          customFields: customFieldValues,
          ...(kind === 'case' ? { steps: cleanSteps } : { checklistItems: cleanChecklist }),
        });
      } else {
        const { item: created } = await api.createItem(projectId, {
          suiteId: suiteId || null,
          kind,
          title: title.trim(),
          description: description.trim() || null,
          preconditions: preconditions.trim() || null,
          priority,
          status,
          automationStatus,
          tags,
          customFields: customFieldValues,
          ...(kind === 'case' ? { steps: cleanSteps } : { checklistItems: cleanChecklist }),
        });
        for (const pf of pendingFiles) {
          const dataBase64 = await fileToBase64(pf.file);
          await api.uploadItemAttachment(created.id, {
            fileName: pf.file.name,
            mimeType: pf.file.type || 'application/octet-stream',
            dataBase64,
          });
        }
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !restoreTarget) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, restoreTarget]);

  const modalTitle = editingItem
    ? kind === 'case'
      ? `${t('editCase')} (${editingItem.code})`
      : `${t('editChecklist')} (${editingItem.code})`
    : kind === 'case'
      ? t('createCase')
      : t('createChecklist');

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/70 flex items-stretch justify-center sm:p-3 md:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !restoreTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 sm:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full h-full flex flex-col overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0 bg-white dark:bg-slate-900">
          <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">{modalTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {editingItem && (
          <div className="px-4 sm:px-6 pt-2.5 border-b border-slate-200 dark:border-slate-800 flex gap-2 bg-slate-50/70 dark:bg-slate-900/80">
            <button
              type="button"
              onClick={() => handleTabSwitch('editor')}
              className={`px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 cursor-pointer ${
                activeTab === 'editor'
                  ? 'border-indigo-600 dark:border-indigo-400 text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t('tabEditor')}
            </button>
            <button
              type="button"
              onClick={() => handleTabSwitch('history')}
              className={`px-3 py-1.5 text-xs font-medium rounded-t-md border-b-2 cursor-pointer inline-flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'border-indigo-600 dark:border-indigo-400 text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-900'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
                {error}
              </div>
            )}
            {revisionsLoading ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">...</div>
            ) : revisions.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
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
                    className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-700 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          v{rev.version}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-medium">
                          {changeLabel}
                        </span>
                        {isCurrent && (
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 font-semibold">
                            {t('revisionCurrentBadge')}
                          </span>
                        )}
                        <span className="text-slate-500 dark:text-slate-400">
                          {rev.authorName ?? 'System'} · {new Date(rev.createdAt).toLocaleString()}
                        </span>
                      </div>
                      {!isCurrent && (
                        <Button size="xs" variant="outline" onClick={() => setRestoreTarget(rev)}>
                          <RotateCcw className="w-3 h-3" />
                          <span>{t('revisionRestoreBtn')}</span>
                        </Button>
                      )}
                    </div>

                    <div className="text-sm font-medium text-slate-900 dark:text-slate-100">{rev.snapshot.title}</div>
                    <div className="flex flex-wrap gap-2 text-xs text-slate-600 dark:text-slate-400">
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
                      <div className="text-xs text-slate-500 dark:text-slate-400">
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
          <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-5xl mx-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('title')} *</label>
            <Input
              type="text"
              required
              placeholder={t('itemTitlePlaceholder')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('suite')}</label>
              <AppSelect
                value={suiteId}
                onValueChange={setSuiteId}
                className="w-full"
                options={[
                  { value: '', label: t('rootItems') },
                  ...suites.map((s) => ({ value: s.id, label: s.title })),
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('priority')}
              </label>
              <AppSelect
                value={priority}
                onValueChange={(v) => setPriority(v as Priority)}
                className="w-full"
                options={[
                  { value: 'critical', label: tPriority('critical') },
                  { value: 'high', label: tPriority('high') },
                  { value: 'medium', label: tPriority('medium') },
                  { value: 'low', label: tPriority('low') },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('status')}</label>
              <AppSelect
                value={status}
                onValueChange={(v) => setStatus(v as TestItemStatus)}
                className="w-full"
                options={[
                  { value: 'active', label: tItemStatus('active') },
                  { value: 'draft', label: tItemStatus('draft') },
                  { value: 'deprecated', label: tItemStatus('deprecated') },
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('automation')}
              </label>
              <AppSelect
                value={automationStatus}
                onValueChange={(v) => setAutomationStatus(v as AutomationStatus)}
                className="w-full"
                options={[
                  { value: 'manual', label: tAutomation('manual') },
                  { value: 'automated', label: tAutomation('automated') },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('tagsLabel')}
              </label>
              <Input
                type="text"
                value={tagsText}
                onChange={(e) => setTagsText(e.target.value)}
                placeholder={t('tagsHint')}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectDesc')}
              </label>
              <Input
                type="text"
                placeholder={t('itemDescPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </div>

          {customFieldDefs.length > 0 && (
            <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                {t('customFieldsSection')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {customFieldDefs.map((field) => {
                  const val = customFieldValues[field.fieldKey];
                  if (field.fieldType === 'boolean') {
                    return (
                      <label
                        key={field.id}
                        className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 pt-1 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) =>
                            setCustomFieldValues((prev) => ({
                              ...prev,
                              [field.fieldKey]: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 dark:border-slate-600"
                        />
                        <span>{field.name}</span>
                      </label>
                    );
                  }
                  if (field.fieldType === 'select') {
                    return (
                      <div key={field.id}>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          {field.name}
                        </label>
                        <AppSelect
                          size="sm"
                          className="w-full"
                          value={typeof val === 'string' ? val : ''}
                          onValueChange={(nextVal) =>
                            setCustomFieldValues((prev) => ({
                              ...prev,
                              [field.fieldKey]: nextVal,
                            }))
                          }
                          options={[
                            { value: '', label: '—' },
                            ...field.options.map((opt) => ({ value: opt, label: opt })),
                          ]}
                        />
                      </div>
                    );
                  }
                  return (
                    <div key={field.id}>
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {field.name}
                      </label>
                      <Input
                        uiSize="sm"
                        type={field.fieldType === 'url' ? 'url' : 'text'}
                        placeholder={field.fieldType === 'url' ? 'https://...' : ''}
                        value={typeof val === 'string' ? val : ''}
                        onChange={(e) =>
                          setCustomFieldValues((prev) => ({
                            ...prev,
                            [field.fieldKey]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {kind === 'case' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('preconditions')}
                </label>
                <AutoTextarea
                  minHeightPx={68}
                  maxHeightPx={180}
                  placeholder={t('preconditionsPlaceholder')}
                  value={preconditions}
                  onChange={(e) => setPreconditions(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                    {t('steps')}
                  </span>
                  <div className="flex items-center gap-2">
                    {sharedSteps.length > 0 && (
                      <div className="w-48">
                        <AppSelect
                          size="sm"
                          className="w-full"
                          value=""
                          onValueChange={(val) => {
                            const found = sharedSteps.find((ss) => ss.id === val);
                            if (!found) return;
                            setSteps((prev) => [
                              ...prev,
                              {
                                action: found.title,
                                expectedResult: '',
                                sharedStepId: found.id,
                              },
                            ]);
                          }}
                          placeholder={t('sharedStepInsert')}
                          options={sharedSteps.map((ss) => ({
                            value: ss.id,
                            label: `${ss.title} (${ss.steps.length})`,
                          }))}
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setSteps([...steps, { action: '', expectedResult: '', sharedStepId: null }])
                      }
                      className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('addStep')}
                    </button>
                  </div>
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
                        ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-400 ring-2 ring-indigo-300 dark:ring-indigo-500/40'
                        : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center gap-1 w-11 shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      <span
                        onMouseDown={() => setDragHandleActiveIdx(idx)}
                        onMouseUp={() => setDragHandleActiveIdx(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                      <span>#{idx + 1}</span>
                    </div>
                    {step.sharedStepId ? (
                      <div className="flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-xs text-indigo-800 dark:text-indigo-200">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-semibold">{t('sharedStepBadge')}:</span>
                        <span className="truncate">{step.action}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex-1 min-w-0">
                          <Input
                            uiSize="sm"
                            type="text"
                            placeholder={t('action')}
                            value={step.action}
                            onChange={(e) => {
                              const next = [...steps];
                              next[idx] = { ...step, action: e.target.value };
                              setSteps(next);
                            }}
                          />
                        </div>
                        <div className="flex-1 min-w-0">
                          <Input
                            uiSize="sm"
                            type="text"
                            placeholder={t('expectedResult')}
                            value={step.expectedResult}
                            onChange={(e) => {
                              const next = [...steps];
                              next[idx] = { ...step, expectedResult: e.target.value };
                              setSteps(next);
                            }}
                          />
                        </div>
                      </>
                    )}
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
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  {t('checklistItems')}
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setBulkOpen(!bulkOpen)}
                    className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline cursor-pointer"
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
                    className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('addChecklistItem')}
                  </button>
                </div>
              </div>

              {bulkOpen && (
                <div className="p-3 rounded-lg bg-indigo-50/60 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
                  <AutoTextarea
                    minHeightPx={96}
                    maxHeightPx={220}
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    placeholder={t('bulkPastePlaceholder')}
                    className="border-indigo-200 dark:border-indigo-500/30"
                  />
                  <Button size="xs" variant="primary" onClick={applyBulkPaste}>
                    {t('applyBulkPaste')}
                  </Button>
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
                      ? 'bg-indigo-50 dark:bg-indigo-500/15 border-indigo-400 ring-2 ring-indigo-300 dark:ring-indigo-500/40'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    onMouseDown={() => setDragHandleActiveIdx(idx)}
                    onMouseUp={() => setDragHandleActiveIdx(null)}
                    className="hidden sm:inline-flex text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical className="w-3.5 h-3.5" />
                  </span>
                  <div>
                    <Input
                      uiSize="sm"
                      type="text"
                      placeholder={t('section')}
                      value={ci.section}
                      onChange={(e) => {
                        const next = [...checklistItems];
                        next[idx] = { ...ci, section: e.target.value };
                        setChecklistItems(next);
                      }}
                    />
                  </div>
                  <div>
                    <Input
                      uiSize="sm"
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
                    />
                  </div>
                  <div>
                    <Input
                      uiSize="sm"
                      type="text"
                      placeholder={t('expectedHint')}
                      value={ci.expectedHint}
                      onChange={(e) => {
                        const next = [...checklistItems];
                        next[idx] = { ...ci, expectedHint: e.target.value };
                        setChecklistItems(next);
                      }}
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

          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                  {t('attachments')}
                </span>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('attachPasteHint')}
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                <span>{uploadingFile ? t('uploading') : t('attachFile')}</span>
                <input
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp,image/gif,.txt,.log,.json,.csv,.pdf,.zip"
                  disabled={uploadingFile}
                  onChange={handleUploadAttachment}
                  className="hidden"
                />
              </label>
            </div>
            {(attachments.length > 0 || pendingFiles.length > 0) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {attachments.map((att) => (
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
                      {att.mimeType.startsWith('image/') ? (
                        <img
                          src={att.url}
                          alt={att.fileName}
                          className="w-9 h-9 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                        />
                      ) : (
                        <FileText className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {att.fileName}
                      </span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDeleteAttachment(att.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {pendingFiles.map((pf) => (
                  <div
                    key={pf.id}
                    className="p-2 rounded-lg border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {pf.previewUrl ? (
                        <img
                          src={pf.previewUrl}
                          alt={pf.file.name}
                          className="w-9 h-9 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                        />
                      ) : (
                        <FileText className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                      )}
                      <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {pf.file.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemovePendingFile(pf.id)}
                      className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
          </div>

          <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90 flex justify-end gap-2 shrink-0">
            {editingItem && onDelete && (
              <Button
                type="button"
                variant="danger"
                className="mr-auto"
                onClick={() => onDelete(editingItem)}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t('delete')}</span>
              </Button>
            )}
            <Button variant="outline" onClick={onClose}>
              {t('cancel')}
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? '...' : t('save')}
            </Button>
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
