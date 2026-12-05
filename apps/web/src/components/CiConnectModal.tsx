import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  GitBranch,
  KeyRound,
  Play,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type {
  ProjectApiTokenSummary,
  ProjectGithubConfigSummary,
  TestRun,
} from '../types';
import { Button, Dialog, Input } from './ui';
import { AppSelect } from './ui/Select';

interface CiConnectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectKey: string;
  canManageIntegrations: boolean;
  initialGithubConfig: ProjectGithubConfigSummary | null;
  onSynced: () => Promise<void> | void;
}

type ModalTab = 'upload' | 'github' | 'push';
type PushMode = 'simple' | 'screenshots' | 'junit';
type PushProvider = 'github' | 'gitlab' | 'jenkins';

type ParsedUploadPayload =
  | { kind: 'playwright'; data: Record<string, unknown> }
  | { kind: 'junit'; data: string }
  | { kind: 'allure'; data: Record<string, unknown>[] };

export function CiConnectModal({
  open,
  onOpenChange,
  projectId,
  projectKey,
  canManageIntegrations,
  initialGithubConfig,
  onSynced,
}: CiConnectModalProps) {
  const { t, formatError } = useI18n();
  const [tab, setTab] = useState<ModalTab>('upload');

  // Upload tab state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadFileName, setUploadFileName] = useState<string>('');
  const [uploadPayload, setUploadPayload] = useState<ParsedUploadPayload | null>(null);
  const [uploadTitle, setUploadTitle] = useState('Local CI Run');
  const [uploadBranch, setUploadBranch] = useState('');
  const [uploadLinkedRunId, setUploadLinkedRunId] = useState('__none__');
  const [uploadAutoMark, setUploadAutoMark] = useState(false);
  const [openRuns, setOpenRuns] = useState<TestRun[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // GitHub Pull Sync tab state
  const [ghConfig, setGhConfig] = useState<ProjectGithubConfigSummary | null>(initialGithubConfig);
  const [ghRepo, setGhRepo] = useState(initialGithubConfig?.repoFullName ?? '');
  const [ghToken, setGhToken] = useState('');
  const [ghClearToken, setGhClearToken] = useState(false);
  const [ghWorkflow, setGhWorkflow] = useState(initialGithubConfig?.workflowFile ?? '');
  const [ghBranch, setGhBranch] = useState(initialGithubConfig?.branchFilter ?? '');
  const [ghArtifact, setGhArtifact] = useState(
    initialGithubConfig?.artifactName ?? 'playwright-report',
  );
  const [ghAutoMark, setGhAutoMark] = useState(initialGithubConfig?.autoMarkAutomated ?? false);
  const [ghSyncing, setGhSyncing] = useState(false);
  const [ghFeedback, setGhFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Auto-push wizard tab state
  const [tokens, setTokens] = useState<ProjectApiTokenSummary[]>([]);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [creatingToken, setCreatingToken] = useState(false);
  const [pushMode, setPushMode] = useState<PushMode>('simple');
  const [pushProvider, setPushProvider] = useState<PushProvider>('github');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [sendingTestRun, setSendingTestRun] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setGhConfig(initialGithubConfig);
    if (initialGithubConfig) {
      setGhRepo(initialGithubConfig.repoFullName);
      setGhWorkflow(initialGithubConfig.workflowFile ?? '');
      setGhBranch(initialGithubConfig.branchFilter ?? '');
      setGhArtifact(initialGithubConfig.artifactName || 'playwright-report');
      setGhAutoMark(initialGithubConfig.autoMarkAutomated);
    }
  }, [initialGithubConfig]);

  useEffect(() => {
    if (!open) return;
    setUploadFeedback(null);
    setGhFeedback(null);
    setPushFeedback(null);

    api
      .listRuns(projectId)
      .then((res) => setOpenRuns(res.runs.filter((r) => r.status === 'open')))
      .catch(() => setOpenRuns([]));

    if (canManageIntegrations) {
      api
        .listApiTokens(projectId)
        .then((res) => setTokens(res.tokens.filter((tk) => !tk.revokedAt)))
        .catch(() => setTokens([]));
    }
  }, [open, projectId, canManageIntegrations]);

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setUploadFeedback(null);
    try {
      const text = await file.text();
      const trimmed = text.trim();
      const isXml = file.name.toLowerCase().endsWith('.xml') || trimmed.startsWith('<');
      if (isXml) {
        if (!/<testcase\b/i.test(trimmed)) {
          setUploadPayload(null);
          setUploadFileName('');
          setUploadFeedback({ ok: false, text: t('ciUploadInvalidJson') });
          return;
        }
        setUploadFileName(file.name);
        setUploadPayload({ kind: 'junit', data: trimmed });
        if (!uploadTitle || uploadTitle === 'Local CI Run') {
          setUploadTitle(file.name.replace(/\.xml$/i, ''));
        }
        return;
      }

      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const allureItems = parsed.filter(
          (x): x is Record<string, unknown> =>
            Boolean(x && typeof x === 'object' && typeof (x as Record<string, unknown>).name === 'string'),
        );
        if (allureItems.length === 0) {
          setUploadPayload(null);
          setUploadFileName('');
          setUploadFeedback({ ok: false, text: t('ciUploadInvalidJson') });
          return;
        }
        setUploadFileName(file.name);
        setUploadPayload({ kind: 'allure', data: allureItems });
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.suites)) {
          setUploadFileName(file.name);
          setUploadPayload({ kind: 'playwright', data: obj });
        } else if (typeof obj.name === 'string' && typeof obj.status === 'string') {
          setUploadFileName(file.name);
          setUploadPayload({ kind: 'allure', data: [obj] });
        } else {
          setUploadPayload(null);
          setUploadFileName('');
          setUploadFeedback({ ok: false, text: t('ciUploadInvalidJson') });
          return;
        }
      } else {
        setUploadPayload(null);
        setUploadFileName('');
        setUploadFeedback({ ok: false, text: t('ciUploadInvalidJson') });
        return;
      }

      if (!uploadTitle || uploadTitle === 'Local CI Run') {
        setUploadTitle(file.name.replace(/\.(json|xml)$/i, ''));
      }
    } catch {
      setUploadPayload(null);
      setUploadFileName('');
      setUploadFeedback({ ok: false, text: t('ciUploadInvalidJson') });
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadPayload || uploading) return;
    setUploading(true);
    setUploadFeedback(null);
    try {
      const reportBody =
        uploadPayload.kind === 'playwright'
          ? { playwrightReport: uploadPayload.data }
          : uploadPayload.kind === 'junit'
            ? { junitXml: uploadPayload.data }
            : { allureResults: uploadPayload.data };
      const res = await api.ingestAutomationRun(projectId, {
        ciProvider: 'generic',
        title: uploadTitle.trim() || 'CI Report',
        branch: uploadBranch.trim() || null,
        linkedRunId: uploadLinkedRunId === '__none__' ? null : uploadLinkedRunId,
        autoMarkAutomated: uploadAutoMark,
        ...reportBody,
      });
      setUploadFeedback({
        ok: true,
        text: `${t('ciUploadSuccess')}: ${res.run.passedCount}/${res.run.totalCount} (${res.matchedCount} matched)`,
      });
      setUploadPayload(null);
      setUploadFileName('');
      await onSynced();
    } catch (err) {
      setUploadFeedback({ ok: false, text: formatError(err) });
    } finally {
      setUploading(false);
    }
  };

  const handleGithubSaveAndSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ghSyncing) return;
    setGhSyncing(true);
    setGhFeedback(null);
    try {
      if (canManageIntegrations) {
        const saved = await api.saveGithubSyncConfig(projectId, {
          repoFullName: ghRepo.trim(),
          workflowFile: ghWorkflow.trim() || null,
          branchFilter: ghBranch.trim() || null,
          artifactName: ghArtifact.trim() || 'playwright-report',
          token: ghToken.trim() || null,
          clearToken: ghClearToken,
          autoMarkAutomated: ghAutoMark,
        });
        setGhConfig(saved.config);
        setGhToken('');
        setGhClearToken(false);
      }
      const res = await api.syncGithubActions(projectId, { limit: 5 });
      setGhFeedback({
        ok: true,
        text: `${t('ciGithubSyncResult')}: +${res.syncedCount} (${res.message})`,
      });
      await onSynced();
    } catch (err) {
      setGhFeedback({ ok: false, text: formatError(err) });
    } finally {
      setGhSyncing(false);
    }
  };

  const handleGithubSyncOnly = async () => {
    if (ghSyncing) return;
    setGhSyncing(true);
    setGhFeedback(null);
    try {
      const res = await api.syncGithubActions(projectId, { limit: 5 });
      setGhFeedback({
        ok: true,
        text: `${t('ciGithubSyncResult')}: +${res.syncedCount} (${res.message})`,
      });
      await onSynced();
    } catch (err) {
      setGhFeedback({ ok: false, text: formatError(err) });
    } finally {
      setGhSyncing(false);
    }
  };

  const handleGithubDisconnect = async () => {
    if (ghSyncing) return;
    setGhSyncing(true);
    setGhFeedback(null);
    try {
      await api.deleteGithubSyncConfig(projectId);
      setGhConfig(null);
      setGhRepo('');
      setGhToken('');
      setGhWorkflow('');
      setGhBranch('');
      await onSynced();
    } catch (err) {
      setGhFeedback({ ok: false, text: formatError(err) });
    } finally {
      setGhSyncing(false);
    }
  };

  const handleQuickCreateToken = async () => {
    if (creatingToken) return;
    setCreatingToken(true);
    setPushFeedback(null);
    try {
      const res = await api.createApiToken(projectId, {
        name: `CI (${new Date().toLocaleDateString()})`,
      });
      setCreatedToken(res.plainTextToken);
      setCopiedToken(false);
      setTokens((prev) => [res.token, ...prev]);
    } catch (err) {
      setPushFeedback({ ok: false, text: formatError(err) });
    } finally {
      setCreatingToken(false);
    }
  };

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'https://tms.example.com';
  const isLocalhost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const getSnippet = (): string => {
    if (pushProvider === 'github') {
      if (pushMode === 'junit') {
        return `- name: Run tests (JUnit XML: Pytest / Jest / Vitest / Cypress / JUnit)
  run: pytest --junitxml=junit-report.xml
  continue-on-error: true

- name: Upload JUnit XML to Testfed
  if: always()
  env:
    TESTFED_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}
  run: |
    curl -fsSL -X POST \\
      "${origin}/api/v1/projects/${projectId}/automation/ingest?ciProvider=github&branch=\${{ github.ref_name }}&buildNumber=\${{ github.run_number }}" \\
      -H "Authorization: Bearer $TESTFED_TOKEN" \\
      -H "Content-Type: application/xml" \\
      --data-binary @junit-report.xml`;
      }
      if (pushMode === 'simple') {
        return `name: E2E Tests -> Testfed
on: [push, pull_request]
jobs:
  e2e:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci && npx playwright install --with-deps chromium
      - name: Run Playwright
        run: npx playwright test --reporter=json > playwright-report.json
        continue-on-error: true
      - name: Upload to Testfed
        if: always()
        env:
          TESTFED_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}
        run: |
          curl -fsSL -X POST \\
            "${origin}/api/v1/projects/${projectId}/automation/ingest?ciProvider=github&branch=\${{ github.ref_name }}&buildNumber=\${{ github.run_number }}" \\
            -H "Authorization: Bearer $TESTFED_TOKEN" \\
            -H "Content-Type: application/json" \\
            --data-binary @playwright-report.json`;
      }
      return `- name: Run Playwright
  run: npx playwright test --reporter=json > playwright-report.json
  continue-on-error: true

- name: Upload to Testfed (with screenshots)
  if: always()
  env:
    TESTFED_URL: ${origin}
    TESTFED_PROJECT_ID: ${projectId}
    TESTFED_API_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}
    TESTFED_REPORT_PATH: playwright-report.json
  run: curl -fsSL "$TESTFED_URL/api/v1/automation/uploader.mjs" | node`;
    }

    if (pushProvider === 'gitlab') {
      if (pushMode === 'junit') {
        return `- name: Run tests (JUnit XML: Pytest / Jest / Vitest / Cypress / JUnit)
  run: pytest --junitxml=junit-report.xml
  continue-on-error: true

- name: Upload JUnit XML to Testfed
  if: always()
  env:
    TESTFED_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}
  run: |
    curl -fsSL -X POST \\
      "${origin}/api/v1/projects/${projectId}/automation/ingest?ciProvider=github&branch=\${{ github.ref_name }}&buildNumber=\${{ github.run_number }}" \\
      -H "Authorization: Bearer $TESTFED_TOKEN" \\
      -H "Content-Type: application/xml" \\
      --data-binary @junit-report.xml`;
      }
      if (pushMode === 'simple') {
        return `playwright_e2e:
  stage: test
  script:
    - npx playwright test --reporter=json > playwright-report.json || TEST_EXIT=$?
    - |
      curl -fsSL -X POST \\
        "${origin}/api/v1/projects/${projectId}/automation/ingest?ciProvider=gitlab&branch=$CI_COMMIT_REF_NAME&buildNumber=$CI_PIPELINE_IID" \\
        -H "Authorization: Bearer $TESTFED_API_TOKEN" \\
        -H "Content-Type: application/json" \\
        --data-binary @playwright-report.json
    - exit \${TEST_EXIT:-0}`;
      }
      return `playwright_e2e:
  stage: test
  script:
    - npx playwright test --reporter=json > playwright-report.json || TEST_EXIT=$?
    - curl -fsSL "${origin}/api/v1/automation/uploader.mjs" | node
    - exit \${TEST_EXIT:-0}
  variables:
    TESTFED_URL: "${origin}"
    TESTFED_PROJECT_ID: "${projectId}"
    TESTFED_REPORT_PATH: "playwright-report.json"`;
    }

    return `post {
  always {
    withCredentials([string(credentialsId: 'testfed-api-token', variable: 'TESTFED_API_TOKEN')]) {
      sh '''
        curl -fsSL -X POST \\
          "${origin}/api/v1/projects/${projectId}/automation/ingest?ciProvider=jenkins&buildNumber=$BUILD_NUMBER" \\
          -H "Authorization: Bearer $TESTFED_API_TOKEN" \\
          -H "Content-Type: application/json" \\
          --data-binary @playwright-report.json
      '''
    }
  }
}`;
  };

  const handleDownloadYaml = () => {
    const content = getSnippet();
    const blob = new Blob([content], { type: 'text/yaml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'testfed-ci.yml';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSendTestRun = async () => {
    if (sendingTestRun) return;
    setSendingTestRun(true);
    setPushFeedback(null);
    try {
      await api.ingestAutomationRun(projectId, {
        ciProvider: 'generic',
        title: `Smoke Verification (${projectKey})`,
        branch: 'main',
        durationMs: 850,
        results: [
          {
            matchedCode: `${projectKey}-1`,
            title: `[${projectKey}-1] Smoke Check`,
            status: 'passed',
            durationMs: 420,
            retryCount: 0,
          },
          {
            title: 'CI Connection Health Check',
            status: 'passed',
            durationMs: 430,
            retryCount: 0,
          },
        ],
      });
      setPushFeedback({ ok: true, text: t('ciPushTestRunSent') });
      await onSynced();
    } catch (err) {
      setPushFeedback({ ok: false, text: formatError(err) });
    } finally {
      setSendingTestRun(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('ciConnectTitle')}
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {/* 3-mode selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
          {(
            [
              { id: 'upload', label: t('ciTabUpload'), icon: Upload },
              { id: 'github', label: t('ciTabGithub'), icon: GitBranch },
              { id: 'push', label: t('ciTabPush'), icon: Terminal },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-white dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: Direct JSON Upload */}
        {tab === 'upload' && (
          <form onSubmit={handleUploadSubmit} className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('ciUploadHint')}</p>

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void handleFile(e.dataTransfer.files?.[0]);
              }}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-indigo-400 dark:hover:border-indigo-500 rounded-xl p-5 text-center cursor-pointer bg-slate-50/70 dark:bg-slate-900/50 transition-colors"
            >
              <Upload className="w-6 h-6 mx-auto mb-1.5 text-indigo-600 dark:text-indigo-400" />
              <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                {uploadFileName ? `${t('ciUploadSelectedFile')}: ${uploadFileName}` : t('ciUploadDropLabel')}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.xml,application/json,application/xml,text/xml"
                className="hidden"
                onChange={(e) => void handleFile(e.target.files?.[0])}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciUploadTitleLabel')}
                </label>
                <Input
                  type="text"
                  uiSize="sm"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciUploadBranchLabel')}
                </label>
                <Input
                  type="text"
                  uiSize="sm"
                  placeholder="main"
                  value={uploadBranch}
                  onChange={(e) => setUploadBranch(e.target.value)}
                />
              </div>
            </div>

            {openRuns.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciUploadLinkedRunLabel')}
                </label>
                <AppSelect
                  size="sm"
                  className="w-full"
                  value={uploadLinkedRunId}
                  onValueChange={setUploadLinkedRunId}
                  options={[
                    { value: '__none__', label: t('ciUploadNoLinkedRun') },
                    ...openRuns.map((r) => ({ value: r.id, label: r.title })),
                  ]}
                />
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={uploadAutoMark}
                onChange={(e) => setUploadAutoMark(e.target.checked)}
              />
              <span>{t('ciUploadAutoMark')}</span>
            </label>

            {uploadFeedback && (
              <div
                className={`p-2.5 rounded-lg border text-xs ${
                  uploadFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {uploadFeedback.text}
              </div>
            )}

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" disabled={!uploadPayload || uploading}>
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? '...' : t('ciUploadSubmitBtn')}</span>
              </Button>
            </div>
          </form>
        )}

        {/* TAB 2: GitHub Actions Pull Sync */}
        {tab === 'github' && (
          <form onSubmit={handleGithubSaveAndSync} className="space-y-3">
            <p className="text-xs text-slate-600 dark:text-slate-300">{t('ciGithubHint')}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciGithubRepoLabel')} *
                </label>
                <Input
                  type="text"
                  required
                  uiSize="sm"
                  disabled={!canManageIntegrations && Boolean(ghConfig)}
                  placeholder={t('ciGithubRepoPlaceholder')}
                  value={ghRepo}
                  onChange={(e) => setGhRepo(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciGithubArtifactLabel')}
                </label>
                <Input
                  type="text"
                  uiSize="sm"
                  disabled={!canManageIntegrations}
                  placeholder="playwright-report"
                  value={ghArtifact}
                  onChange={(e) => setGhArtifact(e.target.value)}
                />
              </div>
            </div>

            {canManageIntegrations && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    {t('ciGithubTokenLabel')}
                  </label>
                  {ghConfig?.hasToken && (
                    <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono">
                      {t('ciGithubTokenSaved')}: {ghConfig.tokenPreview}
                    </span>
                  )}
                </div>
                <Input
                  type="password"
                  uiSize="sm"
                  placeholder={t('ciGithubTokenPlaceholder')}
                  value={ghToken}
                  onChange={(e) => setGhToken(e.target.value)}
                />
                {ghConfig?.hasToken && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ghClearToken}
                      onChange={(e) => setGhClearToken(e.target.checked)}
                    />
                    <span>{t('ciGithubTokenClear')}</span>
                  </label>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciGithubWorkflowLabel')}
                </label>
                <Input
                  type="text"
                  uiSize="sm"
                  disabled={!canManageIntegrations}
                  placeholder="ci.yml"
                  value={ghWorkflow}
                  onChange={(e) => setGhWorkflow(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('ciUploadBranchLabel')}
                </label>
                <Input
                  type="text"
                  uiSize="sm"
                  disabled={!canManageIntegrations}
                  placeholder="main"
                  value={ghBranch}
                  onChange={(e) => setGhBranch(e.target.value)}
                />
              </div>
            </div>

            {canManageIntegrations && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ghAutoMark}
                  onChange={(e) => setGhAutoMark(e.target.checked)}
                />
                <span>{t('ciUploadAutoMark')}</span>
              </label>
            )}

            {ghFeedback && (
              <div
                className={`p-2.5 rounded-lg border text-xs ${
                  ghFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {ghFeedback.text}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {canManageIntegrations && ghConfig ? (
                <button
                  type="button"
                  disabled={ghSyncing}
                  onClick={() => void handleGithubDisconnect()}
                  className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('ciGithubDisconnectBtn')}</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex flex-wrap items-center gap-2">
                {ghConfig && !canManageIntegrations && (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={ghSyncing}
                    onClick={() => void handleGithubSyncOnly()}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ghSyncing ? 'animate-spin' : ''}`} />
                    <span>{t('ciGithubSyncNowBtn')}</span>
                  </Button>
                )}
                {canManageIntegrations && (
                  <Button type="submit" variant="primary" size="sm" disabled={ghSyncing || !ghRepo.trim()}>
                    <RefreshCw className={`w-3.5 h-3.5 ${ghSyncing ? 'animate-spin' : ''}`} />
                    <span>{ghSyncing ? '...' : t('ciGithubSaveAndSyncBtn')}</span>
                  </Button>
                )}
              </div>
            </div>
          </form>
        )}

        {/* TAB 3: Guided CI/CD Auto-Push Wizard */}
        {tab === 'push' && (
          <div className="space-y-4">
            {isLocalhost && (
              <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2 flex-1 min-w-[220px]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{t('ciPushLocalhostWarn')}</span>
                </div>
                <Button type="button" size="xs" variant="secondary" onClick={() => setTab('github')}>
                  {t('ciPushSwitchToGithub')}
                </Button>
              </div>
            )}

            {/* Step 1: Quick Token */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <KeyRound className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                  <span>{t('ciPushStep1Title')}</span>
                  <span className="font-normal text-slate-500 dark:text-slate-400">
                    ({t('ciPushActiveTokensCount')}: {tokens.length})
                  </span>
                </div>
                {canManageIntegrations && (
                  <Button
                    type="button"
                    size="xs"
                    variant="primary"
                    disabled={creatingToken}
                    onClick={() => void handleQuickCreateToken()}
                  >
                    {creatingToken ? '...' : t('ciPushCreateTokenQuick')}
                  </Button>
                )}
              </div>

              {createdToken && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-white dark:bg-slate-950 border border-emerald-300 dark:border-emerald-500/40 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                    {createdToken}
                  </code>
                  <Button
                    type="button"
                    size="xs"
                    variant="success"
                    onClick={() => {
                      void navigator.clipboard?.writeText(createdToken);
                      setCopiedToken(true);
                    }}
                  >
                    {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedToken ? t('apiTokenCopied') : t('apiTokenCopyBtn')}</span>
                  </Button>
                </div>
              )}
            </div>

            {/* Step 2: Workflow YAML */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {t('ciPushStep2Title')}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-[11px]">
                    {(['simple', 'screenshots', 'junit'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setPushMode(m)}
                        className={`px-2 py-0.5 rounded-md cursor-pointer ${
                          pushMode === m
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m === 'simple'
                          ? t('ciPushModeSimple')
                          : m === 'screenshots'
                            ? t('ciPushModeScreenshots')
                            : 'JUnit XML'}
                      </button>
                    ))}
                  </div>
                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-[11px]">
                    {(['github', 'gitlab', 'jenkins'] as const).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPushProvider(p)}
                        className={`px-2 py-0.5 rounded-md cursor-pointer ${
                          pushProvider === p
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 font-medium shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {p === 'github' ? 'GitHub' : p === 'gitlab' ? 'GitLab' : 'Jenkins'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="relative">
                <pre className="p-3 rounded-lg bg-slate-900 dark:bg-slate-950 border border-slate-800 text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed max-h-56">
                  {getSnippet()}
                </pre>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                    <div>• {t('ciPushSecretsHint')}</div>
                    <div>• {t('ciPushMatchHint')}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {pushProvider === 'github' && (
                      <Button type="button" size="xs" variant="secondary" onClick={handleDownloadYaml}>
                        <Download className="w-3 h-3" />
                        <span>{t('ciPushDownloadYaml')}</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="xs"
                      variant="primary"
                      onClick={() => {
                        void navigator.clipboard?.writeText(getSnippet());
                        setCopiedSnippet(true);
                        setTimeout(() => setCopiedSnippet(false), 2000);
                      }}
                    >
                      {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedSnippet ? t('copied') : t('copy')}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3: Verify */}
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {t('ciPushStep3Title')}
              </span>
              <Button
                type="button"
                size="xs"
                variant="primary"
                disabled={sendingTestRun}
                onClick={() => void handleSendTestRun()}
              >
                <Play className="w-3 h-3" />
                <span>{sendingTestRun ? '...' : t('ciPushSendTestRunBtn')}</span>
              </Button>
            </div>

            {pushFeedback && (
              <div
                className={`p-2.5 rounded-lg border text-xs ${
                  pushFeedback.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
                }`}
              >
                {pushFeedback.text}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
