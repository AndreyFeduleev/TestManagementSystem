import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { EditableImportItem, Priority, Suite, TestItemKind } from '../types';
import { AppSelect, Input } from './ui';

interface ImportReviewStepProps {
  items: EditableImportItem[];
  totalParsedCount: number;
  warnings: string[];
  existingSuites?: Suite[];
  onChangeItems: (next: EditableImportItem[]) => void;
}

export function ImportReviewStep({
  items,
  totalParsedCount,
  warnings,
  existingSuites = [],
  onChangeItems,
}: ImportReviewStepProps) {
  const { t, tPriority } = useI18n();
  const isSingleChecklistMode = items.length === 1 && items[0]?.kind === 'checklist';
  const [expandedIdx, setExpandedIdx] = useState<number | null>(
    isSingleChecklistMode ? 0 : null,
  );

  useEffect(() => {
    if (isSingleChecklistMode) {
      setExpandedIdx(0);
    }
  }, [isSingleChecklistMode]);

  const casesCount = items.filter((i) => i.kind === 'case').length;
  const checklistsCount = items.filter((i) => i.kind === 'checklist').length;
  const invalidCount = items.filter((i) => i.title.trim().length === 0).length;

  const updateItem = (idx: number, patch: Partial<EditableImportItem>) => {
    const next = items.map((item, i) => (i === idx ? { ...item, ...patch } : item));
    onChangeItems(next);
  };

  const removeItem = (idx: number) => {
    const next = items.filter((_, i) => i !== idx);
    if (expandedIdx === idx) setExpandedIdx(null);
    onChangeItems(next);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
        <div className="font-semibold text-slate-800 dark:text-slate-100">
          {t('importTotalItems')}: {items.length}
          {totalParsedCount > items.length ? ` / ${totalParsedCount}` : ''} ({t('casesCount')}:{' '}
          {casesCount}, {t('checklistsCount')}: {checklistsCount})
        </div>
        <div className="text-slate-500 dark:text-slate-400">{t('importReviewHint')}</div>
      </div>

      {warnings.length > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-300 text-xs">
          <strong>{t('importWarningsLabel')}:</strong> {warnings.join('; ')}
        </div>
      )}

      {invalidCount > 0 && (
        <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
          {t('importInvalidRowsError')} ({invalidCount})
        </div>
      )}

      <datalist id="testfed-import-suites">
        {existingSuites.map((s) => (
          <option key={s.id} value={s.title} />
        ))}
      </datalist>

      <div className="border border-slate-200 dark:border-slate-700 rounded-lg overflow-auto max-h-80">
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 sticky top-0 z-10">
            <tr>
              <th className="py-2 px-2 w-8">#</th>
              {!isSingleChecklistMode && (
                <th className="py-2 px-2 min-w-[136px]">{t('importField_kind')}</th>
              )}
              <th className="py-2 px-2 min-w-[180px]">{t('importField_title')} *</th>
              <th className="py-2 px-2 min-w-[176px]">{t('importField_suite_path')}</th>
              <th className="py-2 px-2 min-w-[144px]">{t('importField_priority')}</th>
              <th className="py-2 px-2 w-24">{t('importEditStepsBtn')}</th>
              <th className="py-2 px-2 w-9"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item, idx) => {
              const isExpanded = expandedIdx === idx;
              const isTitleEmpty = item.title.trim().length === 0;
              const subCount =
                item.kind === 'case' ? item.steps.length : item.checklistItems.length;

              return (
                <React.Fragment key={idx}>
                  <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-1.5 px-2 text-slate-400 dark:text-slate-500">{idx + 1}</td>
                    {!isSingleChecklistMode && (
                      <td className="py-1.5 px-2">
                        <AppSelect
                          size="sm"
                          value={item.kind}
                          onValueChange={(val) => {
                            const nextKind = val as TestItemKind;
                            if (nextKind === 'checklist' && item.checklistItems.length === 0 && item.steps.length > 0) {
                              updateItem(idx, {
                                kind: 'checklist',
                                checklistItems: item.steps.map((s) => ({
                                  section: null,
                                  title: s.action,
                                  expectedHint: s.expectedResult || null,
                                })),
                                steps: [],
                              });
                            } else if (nextKind === 'case' && item.steps.length === 0 && item.checklistItems.length > 0) {
                              updateItem(idx, {
                                kind: 'case',
                                steps: item.checklistItems.map((c) => ({
                                  action: c.title,
                                  expectedResult: c.expectedHint ?? '',
                                })),
                                checklistItems: [],
                              });
                            } else {
                              updateItem(idx, { kind: nextKind });
                            }
                          }}
                          options={[
                            { value: 'case', label: t('kindCase') },
                            { value: 'checklist', label: t('kindChecklist') },
                          ]}
                          className="w-full"
                        />
                      </td>
                    )}
                    <td className="py-1.5 px-2">
                      <Input
                        uiSize="sm"
                        type="text"
                        value={item.title}
                        onChange={(e) => updateItem(idx, { title: e.target.value })}
                        className={
                          isTitleEmpty
                            ? 'border-rose-400 bg-rose-50 dark:bg-rose-500/15 dark:border-rose-500/50'
                            : ''
                        }
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <Input
                        uiSize="sm"
                        type="text"
                        list="testfed-import-suites"
                        value={item.suitePath ?? ''}
                        placeholder="—"
                        onChange={(e) =>
                          updateItem(idx, { suitePath: e.target.value || null })
                        }
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <AppSelect
                        size="sm"
                        value={item.priority}
                        onValueChange={(val) =>
                          updateItem(idx, { priority: val as Priority })
                        }
                        options={[
                          { value: 'critical', label: tPriority('critical') },
                          { value: 'high', label: tPriority('high') },
                          { value: 'medium', label: tPriority('medium') },
                          { value: 'low', label: tPriority('low') },
                        ]}
                        className="w-full"
                      />
                    </td>
                    <td className="py-1.5 px-2">
                      <button
                        type="button"
                        onClick={() => setExpandedIdx(isExpanded ? null : idx)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-3 h-3" />
                        ) : (
                          <ChevronRight className="w-3 h-3" />
                        )}
                        <span>{subCount}</span>
                      </button>
                    </td>
                    <td className="py-1.5 px-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>

                  {isExpanded && (
                    <tr className="bg-slate-50/90 dark:bg-slate-800/50">
                      <td colSpan={isSingleChecklistMode ? 6 : 7} className="p-3 space-y-2">
                        {item.kind === 'case' ? (
                          <>
                            {item.steps.map((s, sIdx) => (
                              <div key={sIdx} className="grid grid-cols-12 gap-2 items-center">
                                <span className="col-span-1 text-slate-400 dark:text-slate-500 text-right">
                                  #{sIdx + 1}
                                </span>
                                <Input
                                  uiSize="sm"
                                  type="text"
                                  value={s.action}
                                  placeholder={t('importStepActionPlaceholder')}
                                  onChange={(e) => {
                                    const steps = item.steps.map((st, i) =>
                                      i === sIdx ? { ...st, action: e.target.value } : st,
                                    );
                                    updateItem(idx, { steps });
                                  }}
                                  className="col-span-5"
                                />
                                <Input
                                  uiSize="sm"
                                  type="text"
                                  value={s.expectedResult}
                                  placeholder={t('importStepExpectedPlaceholder')}
                                  onChange={(e) => {
                                    const steps = item.steps.map((st, i) =>
                                      i === sIdx ? { ...st, expectedResult: e.target.value } : st,
                                    );
                                    updateItem(idx, { steps });
                                  }}
                                  className="col-span-5"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItem(idx, {
                                      steps: item.steps.filter((_, i) => i !== sIdx),
                                    })
                                  }
                                  className="col-span-1 p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                updateItem(idx, {
                                  steps: [...item.steps, { action: '', expectedResult: '' }],
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{t('importAddStepBtn')}</span>
                            </button>
                          </>
                        ) : (
                          <>
                            {item.checklistItems.map((c, cIdx) => (
                              <div key={cIdx} className="grid grid-cols-12 gap-2 items-center">
                                <Input
                                  uiSize="sm"
                                  type="text"
                                  value={c.section ?? ''}
                                  placeholder={t('importChecklistSectionPlaceholder')}
                                  onChange={(e) => {
                                    const checklistItems = item.checklistItems.map((ci, i) =>
                                      i === cIdx
                                        ? { ...ci, section: e.target.value || null }
                                        : ci,
                                    );
                                    updateItem(idx, { checklistItems });
                                  }}
                                  className="col-span-3"
                                />
                                <Input
                                  uiSize="sm"
                                  type="text"
                                  value={c.title}
                                  placeholder={t('importStepActionPlaceholder')}
                                  onChange={(e) => {
                                    const checklistItems = item.checklistItems.map((ci, i) =>
                                      i === cIdx ? { ...ci, title: e.target.value } : ci,
                                    );
                                    updateItem(idx, { checklistItems });
                                  }}
                                  className="col-span-5"
                                />
                                <Input
                                  uiSize="sm"
                                  type="text"
                                  value={c.expectedHint ?? ''}
                                  placeholder={t('importChecklistHintPlaceholder')}
                                  onChange={(e) => {
                                    const checklistItems = item.checklistItems.map((ci, i) =>
                                      i === cIdx
                                        ? { ...ci, expectedHint: e.target.value || null }
                                        : ci,
                                    );
                                    updateItem(idx, { checklistItems });
                                  }}
                                  className="col-span-3"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItem(idx, {
                                      checklistItems: item.checklistItems.filter(
                                        (_, i) => i !== cIdx,
                                      ),
                                    })
                                  }
                                  className="col-span-1 p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              onClick={() =>
                                updateItem(idx, {
                                  checklistItems: [
                                    ...item.checklistItems,
                                    { section: null, title: '', expectedHint: null },
                                  ],
                                })
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{t('importAddStepBtn')}</span>
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
