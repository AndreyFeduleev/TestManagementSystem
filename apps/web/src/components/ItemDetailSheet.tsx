import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Edit2, FileText } from 'lucide-react';
import { useI18n } from '../i18n';
import type { Priority, Suite, TestItemDetail } from '../types';
import { Sheet } from './ui/Sheet';

interface ItemDetailSheetProps {
  item: TestItemDetail | null;
  suites: Suite[];
  canWrite: boolean;
  onClose: () => void;
  onEdit: (item: TestItemDetail) => void;
}

const PRIORITY_BADGE: Record<Priority, string> = {
  critical: 'bg-rose-100 text-rose-800',
  high: 'bg-amber-100 text-amber-800',
  medium: 'bg-sky-100 text-sky-800',
  low: 'bg-slate-100 text-slate-700',
};

export function ItemDetailSheet({
  item,
  suites,
  canWrite,
  onClose,
  onEdit,
}: ItemDetailSheetProps) {
  const { t, tPriority, tItemStatus, tAutomation } = useI18n();
  const [expandedHints, setExpandedHints] = useState<Set<string>>(new Set());

  if (!item) return null;

  const suiteTitle = item.suiteId
    ? suites.find((s) => s.id === item.suiteId)?.title ?? t('rootItems')
    : t('rootItems');

  const toggleHint = (id: string) => {
    setExpandedHints((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={item.title}
      subtitle={
        <>
          <span className="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded">
            {item.code}
          </span>
          <span
            className={`text-xs font-medium px-2 py-0.5 rounded ${
              item.kind === 'checklist'
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            {item.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}
          </span>
          <span className={`text-xs font-medium px-2 py-0.5 rounded ${PRIORITY_BADGE[item.priority]}`}>
            {tPriority(item.priority)}
          </span>
        </>
      }
      headerActions={
        canWrite ? (
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t('edit')}</span>
          </button>
        ) : null
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {t('close')}
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              <Edit2 className="w-3.5 h-3.5" />
              <span>{t('edit')}</span>
            </button>
          )}
        </>
      }
    >
      {/* Metadata grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
        <div>
          <div className="text-slate-400">{t('suite')}</div>
          <div className="font-medium text-slate-800 truncate">{suiteTitle}</div>
        </div>
        <div>
          <div className="text-slate-400">{t('status')}</div>
          <div className="font-medium text-slate-800">{tItemStatus(item.status)}</div>
        </div>
        <div>
          <div className="text-slate-400">{t('automation')}</div>
          <div className="font-medium text-slate-800">{tAutomation(item.automationStatus)}</div>
        </div>
      </div>

      {item.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <span
              key={tag}
              className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {item.description && (
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('importField_description')}
          </div>
          <div className="text-sm text-slate-800 whitespace-pre-wrap bg-slate-50/70 p-3 rounded-xl border border-slate-200">
            {item.description}
          </div>
        </div>
      )}

      {item.preconditions && (
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('preconditions')}
          </div>
          <div className="text-sm text-slate-800 whitespace-pre-wrap bg-slate-50/70 p-3 rounded-xl border border-slate-200">
            {item.preconditions}
          </div>
        </div>
      )}

      {item.kind === 'case' && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('steps')} ({item.steps.length})
          </div>
          {item.steps.length === 0 ? (
            <div className="text-xs text-slate-400">—</div>
          ) : (
            <div className="space-y-2">
              {item.steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm space-y-1"
                >
                  <div className="font-medium text-slate-900">
                    {idx + 1}. {step.action}
                  </div>
                  {step.expectedResult && (
                    <div className="text-xs text-slate-600">→ {step.expectedResult}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {item.kind === 'checklist' && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('checklistItems')} ({item.checklistItems.length})
          </div>
          {item.checklistItems.length === 0 ? (
            <div className="text-xs text-slate-400">—</div>
          ) : (
            <div className="space-y-1.5">
              {item.checklistItems.map((ci) => {
                const hasHint = Boolean(ci.expectedHint && ci.expectedHint.trim().length > 0);
                const isOpen = expandedHints.has(ci.id);
                return (
                  <div
                    key={ci.id}
                    className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 text-sm">
                        {ci.section && (
                          <span className="text-[11px] font-semibold text-indigo-600 uppercase mr-1.5">
                            [{ci.section}]
                          </span>
                        )}
                        <span className="font-medium text-slate-900">{ci.title}</span>
                      </div>
                      {hasHint && (
                        <button
                          type="button"
                          onClick={() => toggleHint(ci.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          {isOpen ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                          <span>{isOpen ? t('detailsHide') : t('detailsShow')}</span>
                        </button>
                      )}
                    </div>
                    {hasHint && isOpen && (
                      <div className="text-xs text-slate-600 bg-white p-2 rounded-lg border border-slate-200 whitespace-pre-wrap">
                        {ci.expectedHint}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {item.attachments && item.attachments.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            {t('attachments')} ({item.attachments.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {item.attachments.map((att) => (
              <a
                key={att.id}
                href={att.url}
                target="_blank"
                rel="noreferrer"
                className="p-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center gap-2 hover:border-indigo-300"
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
                <span className="text-xs font-medium text-slate-800 truncate">{att.fileName}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
