import React, { useState } from 'react';
import { ArrowDown, ArrowUp, FileText, Paperclip, Plus, Trash2, X } from 'lucide-react';
import { api, fileToBase64 } from '../api';
import { useI18n } from '../i18n';
import type {
  Attachment,
  AutomationStatus,
  Priority,
  Suite,
  TestItemDetail,
  TestItemKind,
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

  const moveStep = (index: number, delta: number) => {
    const next = [...steps];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setSteps(next);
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
                    className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-2"
                  >
                    <div className="w-7 shrink-0 text-xs font-semibold text-slate-500">
                      #{idx + 1}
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
                  className="p-2 rounded-lg bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-[1fr_2fr_1.2fr_auto] gap-2 items-center"
                >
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
                  <div className="flex justify-end">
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
      </div>
    </div>
  );
}
