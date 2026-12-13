import React, { useEffect, useState } from 'react';
import { Edit2, Info, Layers, Plus, Sparkles, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { SharedStepEntry, SharedStepSummary } from '../types';
import { Button, Dialog, Input } from './ui';

interface SharedStepsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  canWrite: boolean;
}

export function SharedStepsModal({
  open,
  onOpenChange,
  projectId,
  canWrite,
}: SharedStepsModalProps) {
  const { t } = useI18n();
  const [list, setList] = useState<SharedStepSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [steps, setSteps] = useState<SharedStepEntry[]>([{ action: '', expectedResult: '' }]);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listSharedSteps(projectId);
      setList(res.sharedSteps);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setFormOpen(false);
      setEditingId(null);
      void load();
    }
  }, [open, projectId]);

  const startNew = () => {
    setEditingId(null);
    setTitle('');
    setSteps([{ action: '', expectedResult: '' }]);
    setFormOpen(true);
  };

  const startFromExample = () => {
    setEditingId(null);
    setTitle(t('sharedStepsExampleTitle'));
    setSteps([
      {
        action: t('sharedStepsExampleStep1Action'),
        expectedResult: t('sharedStepsExampleStep1Expected'),
      },
      {
        action: t('sharedStepsExampleStep2Action'),
        expectedResult: t('sharedStepsExampleStep2Expected'),
      },
    ]);
    setFormOpen(true);
  };

  const startEdit = (item: SharedStepSummary) => {
    setEditingId(item.id);
    setTitle(item.title);
    setSteps(
      item.steps.length > 0
        ? item.steps.map((s) => ({ ...s }))
        : [{ action: '', expectedResult: '' }],
    );
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSteps = steps
      .map((s) => ({ action: s.action.trim(), expectedResult: s.expectedResult.trim() }))
      .filter((s) => s.action.length > 0);
    if (!title.trim() || cleanSteps.length === 0) return;

    setSaving(true);
    try {
      if (editingId) {
        await api.updateSharedStep(editingId, { title: title.trim(), steps: cleanSteps });
      } else {
        await api.createSharedStep(projectId, { title: title.trim(), steps: cleanSteps });
      }
      setFormOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await api.deleteSharedStep(id);
    setList((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('sharedStepsTitle')}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {!formOpen && (
          <div className="p-3 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-tint)] text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--accent-text)]">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>{t('sharedStepsGuideTitle')}</span>
            </div>
            <p className="text-[var(--text-secondary)] leading-relaxed">
              {t('sharedStepsGuideText')}
            </p>
          </div>
        )}

        {!formOpen && canWrite && (
          <div className={list.length === 0 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : ''}>
            <Button type="button" size="md" variant="primary" className="w-full" onClick={startNew}>
              <Plus className="w-4 h-4" />
              <span>{t('sharedStepNewBtn')}</span>
            </Button>
            {list.length === 0 && (
              <Button
                type="button"
                size="md"
                variant="outline"
                className="w-full"
                onClick={startFromExample}
              >
                <Sparkles className="w-4 h-4 text-[var(--accent-text)]" />
                <span>{t('sharedStepsExampleBtn')}</span>
              </Button>
            )}
          </div>
        )}

        {formOpen ? (
          <form onSubmit={handleSave} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {t('sharedStepTitleLabel')} *
              </label>
              <Input
                uiSize="sm"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('sharedStepTitlePlaceholder')}
              />
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {steps.map((s, idx) => (
                <div
                  key={idx}
                  className="p-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row gap-2 items-center"
                >
                  <span className="text-xs font-mono text-[var(--text-muted)] w-6 shrink-0">#{idx + 1}</span>
                  <Input
                    uiSize="sm"
                    placeholder={t('action')}
                    value={s.action}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...s, action: e.target.value };
                      setSteps(next);
                    }}
                  />
                  <Input
                    uiSize="sm"
                    placeholder={t('expectedResult')}
                    value={s.expectedResult}
                    onChange={(e) => {
                      const next = [...steps];
                      next[idx] = { ...s, expectedResult: e.target.value };
                      setSteps(next);
                    }}
                  />
                  {steps.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setSteps(steps.filter((_, i) => i !== idx))}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--semantic-red)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setSteps([...steps, { action: '', expectedResult: '' }])}
                className="text-xs font-medium text-[var(--accent-text)] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('addStep')}</span>
              </button>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-default)]">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setFormOpen(false)}
              >
                {t('cancel')}
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={saving}>
                {t('save')}
              </Button>
            </div>
          </form>
        ) : loading ? (
          <div className="text-xs text-[var(--text-muted)] py-4 text-center">{t('loading')}</div>
        ) : list.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)] py-3 text-center">
            {t('sharedStepsEmpty')}
          </div>
        ) : (
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {list.map((item) => (
              <div
                key={item.id}
                className="p-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-sm text-[var(--text-primary)]">
                    <Layers className="w-4 h-4 text-[var(--accent-text)] shrink-0" />
                    <span>{item.title}</span>
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      ({item.steps.length})
                    </span>
                  </div>
                  {canWrite && (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => startEdit(item)}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => void handleDelete(item.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
                <ol className="list-decimal list-inside text-xs text-[var(--text-secondary)] space-y-0.5 pl-1">
                  {item.steps.map((s, idx) => (
                    <li key={idx} className="truncate">
                      {s.action}
                      {s.expectedResult ? ` → ${s.expectedResult}` : ''}
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
}
