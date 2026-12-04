import React, { useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { api, fileToBase64 } from '../api';
import { useI18n } from '../i18n';
import { SAMPLE_CSV } from '../sampleCsv';
import type {
  CsvImportSummary,
  CsvPreviewResponse,
  EditableImportItem,
  ImportRowMode,
  Priority,
  Suite,
  TabularImportOptions,
  TestItemKind,
} from '../types';
import { ImportMappingStep } from './ImportMappingStep';
import { ImportReviewStep } from './ImportReviewStep';
import { AppSelect } from './ui/Select';
import { AutoTextarea } from './ui/Textarea';

const SAMPLE_MD = `# Auth & Login

## Login works

- Priority: high

### Preconditions
User has a registered account.

### Steps
1. Open login page -> Form is visible
2. Submit valid credentials -> Dashboard opens

## Smoke Checklist

- Kind: checklist
- Priority: medium

### Checklist
- [ ] [Auth] Sign in with email -> Redirects to projects
- [ ] [Auth] Sign out -> Returns to login screen
`;

interface CsvImportModalProps {
  projectId: string;
  suites?: Suite[];
  onClose: () => void;
  onImported: () => void;
}

export function CsvImportModal({ projectId, suites = [], onClose, onImported }: CsvImportModalProps) {
  const { t, formatError } = useI18n();
  const [formatTab, setFormatTab] = useState<'csv' | 'json' | 'xlsx' | 'md'>('csv');
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);

  const [csvText, setCsvText] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [mdText, setMdText] = useState('');
  const [xlsxBase64, setXlsxBase64] = useState('');
  const [xlsxFileName, setXlsxFileName] = useState('');
  const [xlsxSizeBytes, setXlsxSizeBytes] = useState(0);
  const [mode, setMode] = useState<'create' | 'upsert'>('create');

  // Step 2 mapping & defaults
  const [delimiter, setDelimiter] = useState<',' | ';'>(',');
  const [selectedSheet, setSelectedSheet] = useState<string | undefined>(undefined);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [rowMode, setRowMode] = useState<ImportRowMode>('items');
  const [defaultChecklistTitle, setDefaultChecklistTitle] = useState('Imported Checklist');
  const [defaultKind, setDefaultKind] = useState<TestItemKind>('case');
  const [defaultPriority, setDefaultPriority] = useState<Priority>('medium');
  const [defaultSuitePath, setDefaultSuitePath] = useState('');
  const [splitMultilineSteps, setSplitMultilineSteps] = useState(true);
  const [mergeToDescription, setMergeToDescription] = useState<string[]>([]);

  // Preview & Step 3 editable state
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [editableItems, setEditableItems] = useState<EditableImportItem[]>([]);
  const [itemsEdited, setItemsEdited] = useState(false);

  const [summary, setSummary] = useState<CsvImportSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetWizardState = () => {
    setWizardStep(1);
    setPreview(null);
    setEditableItems([]);
    setItemsEdited(false);
    setColumnMap({});
    setMergeToDescription([]);
    setSelectedSheet(undefined);
  };

  const buildTabularOptions = (overrides?: Partial<TabularImportOptions>): TabularImportOptions => ({
    delimiter: formatTab === 'csv' ? (overrides?.delimiter ?? delimiter) : undefined,
    sheetName: formatTab === 'xlsx' ? (overrides?.sheetName ?? selectedSheet) : undefined,
    columnMap: overrides?.columnMap ?? (Object.keys(columnMap).length > 0 ? columnMap : undefined),
    defaultKind: overrides?.defaultKind ?? defaultKind,
    defaultSuitePath: defaultSuitePath.trim() ? defaultSuitePath.trim() : null,
    defaultPriority: overrides?.defaultPriority ?? defaultPriority,
    rowMode: overrides?.rowMode ?? rowMode,
    defaultChecklistTitle:
      rowMode === 'single_checklist'
        ? defaultChecklistTitle.trim() || 'Imported Checklist'
        : undefined,
    mergeToDescription:
      rowMode === 'items' && mergeToDescription.length > 0 ? mergeToDescription : undefined,
    splitMultilineSteps,
    maxPreviewItems: 200,
    ...overrides,
  });

  const runPreview = async (
    opts?: Partial<TabularImportOptions>,
    resetMappingFromSuggested = false,
  ): Promise<CsvPreviewResponse | null> => {
    setError(null);
    setLoading(true);
    try {
      const mergedOpts = buildTabularOptions(opts);
      const res =
        formatTab === 'xlsx'
          ? await api.previewXlsx(projectId, xlsxBase64, mergedOpts)
          : await api.previewCsv(projectId, csvText, mergedOpts);

      setPreview(res);
      if (res.detectedDelimiter) setDelimiter(res.detectedDelimiter);
      if (res.selectedSheet) setSelectedSheet(res.selectedSheet);
      if (resetMappingFromSuggested) {
        setColumnMap(res.suggestedMapping);
        setMergeToDescription([]);
      }
      setEditableItems(res.previewItems);
      setItemsEdited(false);
      return res;
    } catch (err) {
      setError(formatError(err));
      return null;
    } finally {
      setLoading(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSummary(null);
    setError(null);
    if (formatTab === 'xlsx') {
      const b64 = await fileToBase64(file);
      setXlsxBase64(b64);
      setXlsxFileName(file.name);
      setXlsxSizeBytes(file.size);
      resetWizardState();
      return;
    }
    const text = await file.text();
    if (formatTab === 'json') {
      setJsonText(text);
    } else if (formatTab === 'md') {
      setMdText(text);
      resetWizardState();
    } else {
      setCsvText(text);
      resetWizardState();
    }
  };

  const handleInsertSample = () => {
    setCsvText(SAMPLE_CSV);
    resetWizardState();
    setSummary(null);
    setError(null);
  };

  const handleInsertSampleMd = () => {
    setMdText(SAMPLE_MD);
    resetWizardState();
    setSummary(null);
    setError(null);
  };

  const handlePreviewMd = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.previewMarkdown(projectId, mdText);
      if (res.items.length === 0) {
        setError(res.warnings.join('; ') || 'No test items found in Markdown');
        return;
      }
      setPreview({
        headers: [],
        sampleRows: [],
        suggestedMapping: {},
        totalRows: res.totalParsedCount,
        parsedItemsCount: res.totalParsedCount,
        caseCount: res.items.filter((i) => i.kind === 'case').length,
        checklistCount: res.items.filter((i) => i.kind === 'checklist').length,
        previewItems: res.items,
        warnings: res.warnings,
        errors: [],
      });
      setEditableItems(res.items);
      setItemsEdited(false);
      setWizardStep(3);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoToMapping = async () => {
    const res = await runPreview(
      {
        columnMap: undefined,
        delimiter: undefined,
        sheetName: undefined,
        mergeToDescription: undefined,
      },
      true,
    );
    if (res) {
      setWizardStep(2);
    }
  };

  const handleGoToReview = async () => {
    const res = await runPreview(undefined, false);
    if (!res) return;
    if (res.errors.length > 0) {
      setError(res.errors.join('; '));
      return;
    }
    setWizardStep(3);
  };

  const handleImport = async () => {
    setError(null);
    setLoading(true);
    try {
      if (formatTab === 'json') {
        const parsed = JSON.parse(jsonText);
        const res = await api.importJson(projectId, parsed, mode);
        setSummary(res);
        onImported();
        return;
      }

      const useEditedItems =
        wizardStep === 3 &&
        (itemsEdited || (preview !== null && preview.parsedItemsCount <= editableItems.length));

      if (useEditedItems) {
        const sanitized = editableItems.map((item) => ({
          code: item.code?.trim() ? item.code.trim() : undefined,
          kind: item.kind,
          title: item.title.trim(),
          suitePath: item.suitePath?.trim() ? item.suitePath.trim() : null,
          description: item.description,
          preconditions: item.preconditions,
          priority: item.priority,
          status: item.status,
          automationStatus: item.automationStatus,
          tags: item.tags,
          steps:
            item.kind === 'case'
              ? item.steps
                  .filter((s) => s.action.trim().length > 0)
                  .map((s) => ({ action: s.action.trim(), expectedResult: s.expectedResult }))
              : [],
          checklistItems:
            item.kind === 'checklist'
              ? item.checklistItems
                  .filter((c) => c.title.trim().length > 0)
                  .map((c) => ({
                    section: c.section?.trim() ? c.section.trim() : null,
                    title: c.title.trim(),
                    expectedHint: c.expectedHint?.trim() ? c.expectedHint.trim() : null,
                  }))
              : [],
        }));
        const res = await api.importJson(projectId, { items: sanitized }, mode);
        setSummary(res);
      } else if (formatTab === 'md') {
        const res = await api.importMarkdown(projectId, { mode, markdownText: mdText });
        setSummary(res);
      } else if (formatTab === 'xlsx') {
        const res = await api.importXlsx(projectId, xlsxBase64, mode, buildTabularOptions());
        setSummary(res);
      } else {
        const res = await api.importCsv(projectId, csvText, mode, buildTabularOptions());
        setSummary(res);
      }
      onImported();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  const isTabular = formatTab === 'csv' || formatTab === 'xlsx';
  const isMd = formatTab === 'md';
  const hasStep3 = isTabular || isMd;
  const hasEmptyEditableTitle =
    wizardStep === 3 && editableItems.some((i) => i.title.trim().length === 0);
  const canStep1Proceed =
    formatTab === 'csv'
      ? Boolean(csvText.trim())
      : formatTab === 'md'
        ? Boolean(mdText.trim())
        : Boolean(xlsxBase64);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
      <div
        className={`bg-white rounded-xl shadow-xl border border-slate-200 w-full max-h-[92vh] flex flex-col ${
          hasStep3 && wizardStep >= 2 ? 'max-w-5xl' : 'max-w-2xl'
        }`}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900">{t('csvImportTitle')}</h2>
            {!summary && isTabular && (
              <div className="hidden sm:flex items-center gap-1.5 text-xs">
                {([1, 2, 3] as const).map((s) => (
                  <span
                    key={s}
                    className={`px-2 py-0.5 rounded-full font-medium ${
                      wizardStep === s
                        ? 'bg-indigo-600 text-white'
                        : wizardStep > s
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {t(
                      s === 1
                        ? 'importStep1Title'
                        : s === 2
                          ? 'importStep2Title'
                          : 'importStep3Title',
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
              {error}
            </div>
          )}

          {summary ? (
            <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 space-y-2 text-sm">
              <div className="font-semibold">{t('csvDone')}</div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                <div className="p-2 rounded bg-white/80">
                  <div className="text-slate-500">{t('csvCreatedCases')}</div>
                  <div className="font-bold text-base">{summary.createdCases}</div>
                </div>
                <div className="p-2 rounded bg-white/80">
                  <div className="text-slate-500">{t('csvCreatedChecklists')}</div>
                  <div className="font-bold text-base">{summary.createdChecklists}</div>
                </div>
                <div className="p-2 rounded bg-white/80">
                  <div className="text-slate-500">{t('csvUpdatedItems')}</div>
                  <div className="font-bold text-base">{summary.updatedItems}</div>
                </div>
                <div className="p-2 rounded bg-white/80">
                  <div className="text-slate-500">{t('csvCreatedSuites')}</div>
                  <div className="font-bold text-base">{summary.createdSuites}</div>
                </div>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium cursor-pointer"
                >
                  {t('close')}
                </button>
              </div>
            </div>
          ) : (
            <>
              {(wizardStep === 1 || !hasStep3) && (
                <>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
                    {(['csv', 'xlsx', 'md', 'json'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => {
                          setFormatTab(tab);
                          resetWizardState();
                          setError(null);
                        }}
                        className={`px-3 py-1 rounded-md cursor-pointer ${
                          formatTab === tab
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t(
                          tab === 'csv'
                            ? 'importTabCsv'
                            : tab === 'xlsx'
                              ? 'importTabXlsx'
                              : tab === 'md'
                                ? 'mdTabLabel'
                                : 'importTabJson',
                        )}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                        {t('csvChooseFile')}
                      </label>
                      <label
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault();
                          const file = e.dataTransfer.files?.[0];
                          if (!file) return;
                          void handleFile({
                            target: { files: [file] },
                          } as unknown as React.ChangeEvent<HTMLInputElement>);
                        }}
                        className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-50/70 hover:bg-indigo-100/70 transition cursor-pointer"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                            <Upload className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-indigo-950">
                              {t('importDropzonePrimary')} (
                              {formatTab === 'json'
                                ? '.json'
                                : formatTab === 'xlsx'
                                  ? '.xlsx'
                                  : formatTab === 'md'
                                    ? '.md'
                                    : '.csv'}
                              )
                            </div>
                            <div className="text-xs text-indigo-700/80">
                              {xlsxFileName && formatTab === 'xlsx'
                                ? `${t('xlsxSelectedFile')}: ${xlsxFileName}`
                                : t('importDropzoneSub')}
                            </div>
                          </div>
                        </div>
                        <span className="px-3.5 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium shadow-xs shrink-0">
                          {t('importDropzonePrimary')}
                        </span>
                        <input
                          type="file"
                          accept={
                            formatTab === 'json'
                              ? '.json,application/json'
                              : formatTab === 'xlsx'
                                ? '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                                : formatTab === 'md'
                                  ? '.md,.markdown,text/markdown,text/plain'
                                  : '.csv,text/csv'
                          }
                          onChange={handleFile}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t('csvMode')}
                      </label>
                      <AppSelect
                        value={mode}
                        onValueChange={(val) => setMode(val as 'create' | 'upsert')}
                        options={[
                          { value: 'create', label: t('csvModeCreate') },
                          { value: 'upsert', label: t('csvModeUpsert') },
                        ]}
                        className="w-full"
                      />
                    </div>
                  </div>

                  {formatTab === 'csv' ? (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          {t('csvOrPaste')}
                        </label>
                        <button
                          type="button"
                          onClick={handleInsertSample}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>{t('csvInsertSample')}</span>
                        </button>
                      </div>
                      <AutoTextarea
                        minHeightPx={130}
                        maxHeightPx={240}
                        value={csvText}
                        onChange={(e) => {
                          setCsvText(e.target.value);
                          setPreview(null);
                        }}
                        placeholder="code,kind,suite_path,title,priority,step_action,step_expected"
                        className="font-mono text-xs"
                      />
                    </div>
                  ) : formatTab === 'md' ? (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-xs font-medium text-slate-700">
                          {t('mdPasteLabel')}
                        </label>
                        <button
                          type="button"
                          onClick={handleInsertSampleMd}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                        >
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                          <span>{t('insertSampleMd')}</span>
                        </button>
                      </div>
                      <AutoTextarea
                        minHeightPx={140}
                        maxHeightPx={260}
                        value={mdText}
                        onChange={(e) => {
                          setMdText(e.target.value);
                          setPreview(null);
                        }}
                        placeholder="# Suite&#10;&#10;## Test Case Title&#10;1. Action -> Expected"
                        className="font-mono text-xs"
                      />
                    </div>
                  ) : formatTab === 'json' ? (
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t('jsonOrPaste')}
                      </label>
                      <AutoTextarea
                        minHeightPx={130}
                        maxHeightPx={240}
                        value={jsonText}
                        onChange={(e) => setJsonText(e.target.value)}
                        placeholder='{"format":"testfed-json","version":1,"items":[{"kind":"case","title":"Login works"}]}'
                        className="font-mono text-xs"
                      />
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <div>{t('xlsxFileHint')}</div>
                      {xlsxFileName && (
                        <div className="font-medium text-slate-800">
                          {t('xlsxSelectedFile')}: {xlsxFileName} (
                          {Math.max(1, Math.round(xlsxSizeBytes / 1024))} KB)
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {isTabular && wizardStep === 2 && preview && (
                <ImportMappingStep
                  format={formatTab}
                  headers={preview.headers}
                  sampleRows={preview.sampleRows}
                  sheetNames={preview.sheetNames}
                  selectedSheet={selectedSheet}
                  delimiter={delimiter}
                  columnMap={columnMap}
                  rowMode={rowMode}
                  defaultChecklistTitle={defaultChecklistTitle}
                  defaultKind={defaultKind}
                  defaultPriority={defaultPriority}
                  defaultSuitePath={defaultSuitePath}
                  splitMultilineSteps={splitMultilineSteps}
                  mergeToDescription={mergeToDescription}
                  onChangeSheet={(sheet) => {
                    setSelectedSheet(sheet);
                    void runPreview({ sheetName: sheet, columnMap: undefined }, true);
                  }}
                  onChangeDelimiter={(delim) => {
                    setDelimiter(delim);
                    void runPreview({ delimiter: delim, columnMap: undefined }, true);
                  }}
                  onChangeColumnMap={setColumnMap}
                  onChangeRowMode={setRowMode}
                  onChangeChecklistTitle={setDefaultChecklistTitle}
                  onChangeDefaultKind={setDefaultKind}
                  onChangeDefaultPriority={setDefaultPriority}
                  onChangeDefaultSuitePath={setDefaultSuitePath}
                  onChangeSplitMultilineSteps={setSplitMultilineSteps}
                  onChangeMergeToDescription={setMergeToDescription}
                />
              )}

              {hasStep3 && wizardStep === 3 && preview && (
                <ImportReviewStep
                  items={editableItems}
                  totalParsedCount={preview.parsedItemsCount}
                  warnings={preview.warnings}
                  existingSuites={suites}
                  onChangeItems={(next) => {
                    setEditableItems(next);
                    setItemsEdited(true);
                  }}
                />
              )}

              <div className="pt-2 flex flex-wrap justify-between gap-2 border-t border-slate-100">
                <div>
                  {hasStep3 && wizardStep > 1 && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setError(null);
                        setWizardStep(wizardStep === 3 ? (isMd ? 1 : 2) : 1);
                      }}
                      className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {t('importBack')}
                    </button>
                  )}
                </div>

                <div className="flex gap-2">
                  {formatTab === 'json' ? (
                    <button
                      type="button"
                      onClick={handleImport}
                      disabled={loading || !jsonText.trim()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {loading ? '...' : t('csvImportBtn')}
                    </button>
                  ) : wizardStep === 1 ? (
                    <button
                      type="button"
                      onClick={isMd ? handlePreviewMd : handleGoToMapping}
                      disabled={loading || !canStep1Proceed}
                      className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {loading ? '...' : t(isMd ? 'importNextReview' : 'importNextMapping')}
                    </button>
                  ) : wizardStep === 2 ? (
                    <button
                      type="button"
                      onClick={handleGoToReview}
                      disabled={loading}
                      className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {loading ? '...' : t('importNextReview')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleImport}
                      disabled={loading || editableItems.length === 0 || hasEmptyEditableTitle}
                      className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {loading
                        ? '...'
                        : `${t('csvImportBtn')} (${preview?.parsedItemsCount ?? editableItems.length})`}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
