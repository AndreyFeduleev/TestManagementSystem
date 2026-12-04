import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ListChecks, FileText } from 'lucide-react';
import { useI18n, type TranslationKey } from '../i18n';
import type { ImportRowMode, Priority, TestItemKind } from '../types';
import { AppSelect } from './ui/Select';

const CASE_CORE_FIELDS = [
  'title',
  'suite_path',
  'step_action',
  'step_expected',
  'priority',
] as const;

const CHECKLIST_CORE_FIELDS = [
  'title',
  'step_section',
  'step_expected',
] as const;

const ALL_CANONICAL_FIELDS = [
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
  const [showAdvancedCols, setShowAdvancedCols] = useState(false);
  const [showParsingAdvanced, setShowParsingAdvanced] = useState(false);

  const isChecklistPreset = rowMode === 'single_checklist';
  const coreFields: readonly string[] = isChecklistPreset
    ? CHECKLIST_CORE_FIELDS
    : CASE_CORE_FIELDS;
  const secondaryFields = ALL_CANONICAL_FIELDS.filter((f) => !coreFields.includes(f));
  const visibleFields = showAdvancedCols
    ? [...coreFields, ...secondaryFields]
    : coreFields;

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

  const selectPreset = (preset: 'case' | 'checklist') => {
    if (preset === 'checklist') {
      onChangeRowMode('single_checklist');
      onChangeDefaultKind('checklist');
    } else {
      onChangeRowMode('items');
      onChangeDefaultKind('case');
    }
  };

  return (
    <div className="space-y-4">
      {/* 2-variant preset selector: Test Cases vs Checklist */}
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-slate-800">{t('importPresetTitle')}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => selectPreset('case')}
            className={`text-left p-3 rounded-xl border-2 transition cursor-pointer flex items-start gap-2.5 ${
              !isChecklistPreset
                ? 'border-indigo-600 bg-indigo-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <FileText
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                !isChecklistPreset ? 'text-indigo-600' : 'text-slate-400'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-slate-900">{t('importPresetCases')}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{t('importPresetCasesDesc')}</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => selectPreset('checklist')}
            className={`text-left p-3 rounded-xl border-2 transition cursor-pointer flex items-start gap-2.5 ${
              isChecklistPreset
                ? 'border-emerald-600 bg-emerald-50/70'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <ListChecks
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                isChecklistPreset ? 'text-emerald-600' : 'text-slate-400'
              }`}
            />
            <div>
              <div className="text-xs font-semibold text-slate-900">
                {t('importPresetChecklist')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                {t('importPresetChecklistDesc')}
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Format & default settings */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {format === 'xlsx' && sheetNames && sheetNames.length > 1 && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('importSheetLabel')}
              </label>
              <AppSelect
                size="sm"
                value={selectedSheet ?? sheetNames[0] ?? ''}
                onValueChange={onChangeSheet}
                options={sheetNames.map((name) => ({ value: name, label: name }))}
                className="w-full"
              />
            </div>
          )}

          {isChecklistPreset && (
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
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('importDefaultPriorityLabel')}
            </label>
            <AppSelect
              size="sm"
              value={defaultPriority}
              onValueChange={(val) => onChangeDefaultPriority(val as Priority)}
              options={[
                { value: 'critical', label: tPriority('critical') },
                { value: 'high', label: tPriority('high') },
                { value: 'medium', label: tPriority('medium') },
                { value: 'low', label: tPriority('low') },
              ]}
              className="w-full"
            />
          </div>
        </div>

        <div className="border-t border-slate-200/80 pt-2">
          <button
            type="button"
            onClick={() => setShowParsingAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-indigo-700 cursor-pointer"
          >
            {showParsingAdvanced ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>{t('importParsingAdvanced')}</span>
          </button>

          {showParsingAdvanced && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-2.5">
              {format === 'csv' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('csvDelimiterLabel')}
                  </label>
                  <AppSelect
                    size="sm"
                    value={delimiter}
                    onValueChange={(val) => onChangeDelimiter(val as ',' | ';')}
                    options={[
                      { value: ',', label: 'Comma (,)' },
                      { value: ';', label: 'Semicolon (;)' },
                    ]}
                    className="w-full"
                  />
                </div>
              )}

              {!isChecklistPreset && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('importDefaultKindLabel')}
                  </label>
                  <AppSelect
                    size="sm"
                    value={defaultKind}
                    onValueChange={(val) => onChangeDefaultKind(val as TestItemKind)}
                    options={[
                      { value: 'case', label: t('kindCase') },
                      { value: 'checklist', label: t('kindChecklist') },
                    ]}
                    className="w-full"
                  />
                </div>
              )}

              <div>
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

              {!isChecklistPreset && (
                <div className="sm:col-span-2 lg:col-span-3 flex items-center pt-1">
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
              )}
            </div>
          )}
        </div>
      </div>

      {/* Minimal column mapping table + expandable advanced fields */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs font-semibold text-slate-800">
            {t('importMappingTableTitle')}
          </span>
          <button
            type="button"
            onClick={() => setShowAdvancedCols((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
          >
            {showAdvancedCols ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>
              {showAdvancedCols
                ? t('importHideAdvancedCols')
                : `${t('importShowAdvancedCols')} (${secondaryFields.length})`}
            </span>
          </button>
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
              {visibleFields.map((field) => {
                const selectedHeader = columnMap[field] ?? '';
                const isRequired = field === 'title';
                const fieldLabel =
                  isChecklistPreset && field === 'title'
                    ? t('importField_step_action')
                    : t(`importField_${field}` as TranslationKey);
                return (
                  <tr key={field} className="hover:bg-slate-50/70">
                    <td className="py-1.5 px-3 font-medium text-slate-800">
                      {fieldLabel}
                      {isRequired && <span className="text-rose-600 ml-0.5">*</span>}
                    </td>
                    <td className="py-1.5 px-3">
                      <AppSelect
                        size="sm"
                        value={selectedHeader}
                        onValueChange={(val) =>
                          onChangeColumnMap({ ...columnMap, [field]: val })
                        }
                        options={[
                          { value: '', label: t('importIgnoreCol') },
                          ...headers.map((h) => ({ value: h, label: h })),
                        ]}
                        className="w-full"
                      />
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

      {!isChecklistPreset && extraColumns.length > 0 && (
        <div className="p-3 rounded-lg bg-indigo-50/60 border border-indigo-200/80 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-indigo-950">
              {t('importExtraColsTitle')}
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => onChangeMergeToDescription(extraColumns)}
                className="text-indigo-700 hover:underline font-medium cursor-pointer"
              >
                {t('importSelectAllExtra')}
              </button>
              <span className="text-indigo-300">·</span>
              <button
                type="button"
                onClick={() => onChangeMergeToDescription([])}
                className="text-slate-600 hover:underline cursor-pointer"
              >
                {t('importClearAllExtra')}
              </button>
            </div>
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
