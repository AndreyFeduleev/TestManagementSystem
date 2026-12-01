import React from 'react';
import { useI18n, type TranslationKey } from '../i18n';
import type { ImportRowMode, Priority, TestItemKind } from '../types';

const CANONICAL_FIELDS = [
  'title',
  'suite_path',
  'kind',
  'step_action',
  'step_expected',
  'step_section',
  'priority',
  'code',
  'description',
  'preconditions',
  'tags',
  'status',
  'automation_status',
] as const;

interface ImportMappingStepProps {
  format: 'csv' | 'xlsx';
  headers: string[];
  sampleRows: string[][];
  sheetNames?: string[];
  selectedSheet?: string;
  delimiter: ',' | ';';
  columnMap: Record<string, string>;
  rowMode: ImportRowMode;
  defaultChecklistTitle: string;
  defaultKind: TestItemKind;
  defaultPriority: Priority;
  defaultSuitePath: string;
  splitMultilineSteps: boolean;
  mergeToDescription: string[];
  onChangeSheet: (sheetName: string) => void;
  onChangeDelimiter: (delimiter: ',' | ';') => void;
  onChangeColumnMap: (next: Record<string, string>) => void;
  onChangeRowMode: (mode: ImportRowMode) => void;
  onChangeChecklistTitle: (title: string) => void;
  onChangeDefaultKind: (kind: TestItemKind) => void;
  onChangeDefaultPriority: (priority: Priority) => void;
  onChangeDefaultSuitePath: (path: string) => void;
  onChangeSplitMultilineSteps: (split: boolean) => void;
  onChangeMergeToDescription: (cols: string[]) => void;
}

export function ImportMappingStep({
  format,
  headers,
  sampleRows,
  sheetNames,
  selectedSheet,
  delimiter,
  columnMap,
  rowMode,
  defaultChecklistTitle,
  defaultKind,
  defaultPriority,
  defaultSuitePath,
  splitMultilineSteps,
  mergeToDescription,
  onChangeSheet,
  onChangeDelimiter,
  onChangeColumnMap,
  onChangeRowMode,
  onChangeChecklistTitle,
  onChangeDefaultKind,
  onChangeDefaultPriority,
  onChangeDefaultSuitePath,
  onChangeSplitMultilineSteps,
  onChangeMergeToDescription,
}: ImportMappingStepProps) {
  const { t, tPriority } = useI18n();

  const mappedColumns = new Set(Object.values(columnMap).filter((v) => v.length > 0));
  const extraColumns = headers.filter((h) => h.length > 0 && !mappedColumns.has(h));

  const samplePreviewForHeader = (headerName: string): string => {
    if (!headerName) return '—';
    const colIdx = headers.indexOf(headerName);
    if (colIdx === -1) return '—';
    const vals = sampleRows
      .map((r) => (r[colIdx] ?? '').trim())
      .filter((v) => v.length > 0)
      .slice(0, 2);
    return vals.length > 0 ? vals.join(' | ') : '—';
  };

  const toggleMergeCol = (col: string) => {
    if (mergeToDescription.includes(col)) {
      onChangeMergeToDescription(mergeToDescription.filter((c) => c !== col));
    } else {
      onChangeMergeToDescription([...mergeToDescription, col]);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3">
        {format === 'xlsx' && sheetNames && sheetNames.length > 1 && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('importSheetLabel')}
            </label>
            <select
              value={selectedSheet ?? sheetNames[0] ?? ''}
              onChange={(e) => onChangeSheet(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            >
              {sheetNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}

        {format === 'csv' && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('csvDelimiterLabel')}
            </label>
            <select
              value={delimiter}
              onChange={(e) => onChangeDelimiter(e.target.value as ',' | ';')}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            >
              <option value=",">Comma (,)</option>
              <option value=";">Semicolon (;)</option>
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {t('importRowModeLabel')}
          </label>
          <select
            value={rowMode}
            onChange={(e) => onChangeRowMode(e.target.value as ImportRowMode)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
          >
            <option value="items">{t('importRowModeItems')}</option>
            <option value="single_checklist">{t('importRowModeSingleChecklist')}</option>
          </select>
        </div>

        {rowMode === 'single_checklist' ? (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('importChecklistTitleLabel')} *
            </label>
            <input
              type="text"
              value={defaultChecklistTitle}
              onChange={(e) => onChangeChecklistTitle(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('importDefaultKindLabel')}
            </label>
            <select
              value={defaultKind}
              onChange={(e) => onChangeDefaultKind(e.target.value as TestItemKind)}
              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
            >
              <option value="case">{t('kindCase')}</option>
              <option value="checklist">{t('kindChecklist')}</option>
            </select>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {t('importDefaultPriorityLabel')}
          </label>
          <select
            value={defaultPriority}
            onChange={(e) => onChangeDefaultPriority(e.target.value as Priority)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
          >
            <option value="critical">{tPriority('critical')}</option>
            <option value="high">{tPriority('high')}</option>
            <option value="medium">{tPriority('medium')}</option>
            <option value="low">{tPriority('low')}</option>
          </select>
        </div>

        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            {t('importDefaultSuiteLabel')}
          </label>
          <input
            type="text"
            value={defaultSuitePath}
            placeholder={t('importDefaultSuitePlaceholder')}
            onChange={(e) => onChangeDefaultSuitePath(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
          />
        </div>

        <div className="sm:col-span-2 flex items-end pb-1">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={splitMultilineSteps}
              onChange={(e) => onChangeSplitMultilineSteps(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>{t('importSplitMultilineLabel')}</span>
          </label>
        </div>
      </div>

      <div>
        <div className="text-xs font-semibold text-slate-800 mb-2">
          {t('importMappingTableTitle')}
        </div>
        <div className="border border-slate-200 rounded-lg overflow-hidden max-h-64 overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
              <tr>
                <th className="py-2 px-3 w-1/4">{t('importFieldCol')}</th>
                <th className="py-2 px-3 w-1/3">{t('importFileCol')}</th>
                <th className="py-2 px-3">{t('importSampleCol')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {CANONICAL_FIELDS.map((field) => {
                const selectedHeader = columnMap[field] ?? '';
                const isRequired = rowMode === 'items' && field === 'title';
                return (
                  <tr key={field} className="hover:bg-slate-50/70">
                    <td className="py-1.5 px-3 font-medium text-slate-800">
                      {t(`importField_${field}` as TranslationKey)}
                      {isRequired && <span className="text-rose-600 ml-0.5">*</span>}
                    </td>
                    <td className="py-1.5 px-3">
                      <select
                        value={selectedHeader}
                        onChange={(e) =>
                          onChangeColumnMap({ ...columnMap, [field]: e.target.value })
                        }
                        className="w-full px-2 py-1 rounded border border-slate-300 bg-white text-xs"
                      >
                        <option value="">{t('importIgnoreCol')}</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-1.5 px-3 text-slate-500 truncate max-w-xs">
                      {samplePreviewForHeader(selectedHeader)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {rowMode === 'items' && extraColumns.length > 0 && (
        <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200/80 space-y-2">
          <div className="text-xs font-medium text-indigo-950">
            {t('importExtraColsTitle')}
          </div>
          <div className="flex flex-wrap gap-2">
            {extraColumns.map((col) => (
              <label
                key={col}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white border border-indigo-200 text-xs text-slate-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={mergeToDescription.includes(col)}
                  onChange={() => toggleMergeCol(col)}
                  className="rounded border-slate-300"
                />
                <span>{col}</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
