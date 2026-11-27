import React, { useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { api, fileToBase64 } from '../api';
import { useI18n } from '../i18n';
import { SAMPLE_CSV } from '../sampleCsv';
import type { CsvImportSummary, CsvPreviewResponse } from '../types';

interface CsvImportModalProps {
  projectId: string;
  onClose: () => void;
  onImported: () => void;
}

export function CsvImportModal({ projectId, onClose, onImported }: CsvImportModalProps) {
  const { t } = useI18n();
  const [formatTab, setFormatTab] = useState<'csv' | 'json' | 'xlsx'>('csv');
  const [csvText, setCsvText] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [xlsxBase64, setXlsxBase64] = useState('');
  const [xlsxFileName, setXlsxFileName] = useState('');
  const [xlsxSizeBytes, setXlsxSizeBytes] = useState(0);
  const [mode, setMode] = useState<'create' | 'upsert'>('create');
  const [preview, setPreview] = useState<CsvPreviewResponse | null>(null);
  const [summary, setSummary] = useState<CsvImportSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (formatTab === 'xlsx') {
      const b64 = await fileToBase64(file);
      setXlsxBase64(b64);
      setXlsxFileName(file.name);
      setXlsxSizeBytes(file.size);
      setSummary(null);
      setError(null);
      return;
    }
    const text = await file.text();
    if (formatTab === 'json') {
      setJsonText(text);
    } else {
      setCsvText(text);
      setPreview(null);
    }
    setSummary(null);
  };

  const handleInsertSample = () => {
    setCsvText(SAMPLE_CSV);
    setPreview(null);
    setSummary(null);
    setError(null);
  };

  const handlePreview = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.previewCsv(projectId, csvText);
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview error');
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    setError(null);
    setLoading(true);
    try {
      if (formatTab === 'json') {
        const parsed = JSON.parse(jsonText);
        const res = await api.importJson(projectId, parsed, mode);
        setSummary(res);
      } else if (formatTab === 'xlsx') {
        const res = await api.importXlsx(projectId, xlsxBase64, mode);
        setSummary(res);
      } else {
        const res = await api.importCsv(projectId, csvText, mode);
        setSummary(res);
      }
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
      <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">{t('csvImportTitle')}</h2>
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
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setFormatTab('csv');
                    setError(null);
                  }}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    formatTab === 'csv'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('importTabCsv')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormatTab('json');
                    setError(null);
                  }}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    formatTab === 'json'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('importTabJson')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormatTab('xlsx');
                    setError(null);
                  }}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    formatTab === 'xlsx'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t('importTabXlsx')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('csvChooseFile')}
                  </label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-sm text-slate-700 cursor-pointer">
                    <Upload className="w-4 h-4 text-slate-500" />
                    <span>
                      {formatTab === 'json'
                        ? '.json'
                        : formatTab === 'xlsx'
                          ? '.xlsx'
                          : '.csv'}
                    </span>
                    <input
                      type="file"
                      accept={
                        formatTab === 'json'
                          ? '.json,application/json'
                          : formatTab === 'xlsx'
                            ? '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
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
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as 'create' | 'upsert')}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    <option value="create">{t('csvModeCreate')}</option>
                    <option value="upsert">{t('csvModeUpsert')}</option>
                  </select>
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
                  <textarea
                    rows={6}
                    value={csvText}
                    onChange={(e) => {
                      setCsvText(e.target.value);
                      setPreview(null);
                    }}
                    placeholder="code,kind,suite_path,title,priority,step_action,step_expected"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-xs"
                  />
                </div>
              ) : formatTab === 'json' ? (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('jsonOrPaste')}
                  </label>
                  <textarea
                    rows={6}
                    value={jsonText}
                    onChange={(e) => setJsonText(e.target.value)}
                    placeholder='{"format":"testfed-json","version":1,"items":[{"kind":"case","title":"Login works"}]}'
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-xs"
                  />
                </div>
              ) : (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                  <div>{t('xlsxFileHint')}</div>
                  {xlsxFileName && (
                    <div className="font-medium text-slate-800">
                      {t('xlsxSelectedFile')}: {xlsxFileName} ({Math.max(1, Math.round(xlsxSizeBytes / 1024))} KB)
                    </div>
                  )}
                </div>
              )}

              {formatTab === 'csv' && preview && (
                <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-2 text-xs">
                  <div className="font-semibold text-slate-800">
                    {t('csvPreviewSummary')}: {preview.parsedItemsCount} ({t('casesCount')}:{' '}
                    {preview.caseCount}, {t('checklistsCount')}: {preview.checklistCount}) ·{' '}
                    {t('csvDelimiterLabel')}: <code>{preview.detectedDelimiter}</code>
                  </div>
                  {preview.errors.length > 0 && (
                    <div className="text-rose-600">{preview.errors.join('; ')}</div>
                  )}
                  <ul className="space-y-1 text-slate-700">
                    {preview.previewItems.map((item, i) => (
                      <li key={i} className="truncate">
                        <span className="font-semibold">
                          [{item.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}]
                        </span>{' '}
                        {item.title} {item.suitePath ? `(${item.suitePath})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                {formatTab === 'csv' && (
                  <button
                    type="button"
                    onClick={handlePreview}
                    disabled={loading || !csvText.trim()}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                  >
                    {t('csvPreviewBtn')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={
                    loading ||
                    (formatTab === 'csv'
                      ? !csvText.trim() || (preview?.errors.length ?? 0) > 0
                      : formatTab === 'json'
                        ? !jsonText.trim()
                        : !xlsxBase64)
                  }
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {t('csvImportBtn')}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
