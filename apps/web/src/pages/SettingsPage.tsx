import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Download, FolderKanban, KeyRound, Link2, Mail, PlugZap, ShieldCheck, Terminal, Trash2, UserPlus } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type AuditEvent,
  type HealthResponse,
  type Project,
  type ProjectApiTokenSummary,
  type ProjectIntegration,
  type PublicUser,
  type UserRole,
} from '../types';

interface SettingsPageProps {
  user: PublicUser;
  onNavigate?: (path: string) => void;
}

export function SettingsPage({ user, onNavigate }: SettingsPageProps) {
  const { t, tRole, formatError } = useI18n();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [integrations, setIntegrations] = useState<ProjectIntegration[]>([]);

  const [createUserMode, setCreateUserMode] = useState<'invite' | 'manual'>('invite');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('tester');
  const [error, setError] = useState<string | null>(null);
  const [generatedLink, setGeneratedLink] = useState<{
    url: string;
    emailSent: boolean;
    emailError?: string;
    label: string;
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwFeedback, setPwFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [provider, setProvider] = useState<'youtrack' | 'jira'>('youtrack');
  const [intName, setIntName] = useState('');
  const [intUrl, setIntUrl] = useState('');
  const [intAuthType, setIntAuthType] = useState<'bearer' | 'basic'>('bearer');
  const [intCreds, setIntCreds] = useState('');
  const [intDefaultKey, setIntDefaultKey] = useState('');
  const [intFeedback, setIntFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [confirmDeleteIntId, setConfirmDeleteIntId] = useState<string | null>(null);

  const [apiTokens, setApiTokens] = useState<ProjectApiTokenSummary[]>([]);
  const [tokenName, setTokenName] = useState('');
  const [tokenExpiry, setTokenExpiry] = useState<'never' | '30' | '90' | '365'>('never');
  const [createdPlainToken, setCreatedPlainToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRevokeTokenId, setConfirmRevokeTokenId] = useState<string | null>(null);
  const [ciSnippetTab, setCiSnippetTab] = useState<'github' | 'gitlab' | 'jenkins'>('github');
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const isAdmin = can(user.role, 'users.manage');
  const canManageIntegrations = can(user.role, 'integrations.manage');

  const loadIntegrations = useCallback(async (pid: string) => {
    if (!pid) {
      setIntegrations([]);
      return;
    }
    try {
      const res = await api.listIntegrations(pid);
      setIntegrations(res.integrations);
    } catch (err) {
      setIntFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to load integrations',
      });
    }
  }, []);

  const loadApiTokens = useCallback(async (pid: string) => {
    if (!pid) {
      setApiTokens([]);
      return;
    }
    try {
      const res = await api.listApiTokens(pid);
      setApiTokens(res.tokens);
    } catch {
      setApiTokens([]);
    }
  }, []);

  const loadBase = useCallback(async () => {
    const [h, pRes] = await Promise.all([api.getHealth(), api.listProjects()]);
    setHealth(h);
    setProjects(pRes.projects);
    setSelectedProjectId((prev) => prev || pRes.projects[0]?.id || '');

    if (isAdmin) {
      const [uRes, aRes] = await Promise.all([api.listUsers(), api.listAudit(50)]);
      setUsers(uRes.users);
      setSmtpConfigured(Boolean(uRes.smtpConfigured));
      setAudit(aRes.events);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selectedProjectId) {
      void loadIntegrations(selectedProjectId);
      if (canManageIntegrations) {
        void loadApiTokens(selectedProjectId);
      }
    } else {
      setIntegrations([]);
      setApiTokens([]);
    }
  }, [selectedProjectId, canManageIntegrations, loadIntegrations, loadApiTokens]);

  const handleCreateApiToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !tokenName.trim()) return;
    setTokenFeedback(null);
    setCreatedPlainToken(null);
    setCopiedToken(false);
    try {
      const res = await api.createApiToken(selectedProjectId, {
        name: tokenName.trim(),
        ...(tokenExpiry !== 'never' ? { expiresInDays: Number(tokenExpiry) } : {}),
      });
      setCreatedPlainToken(res.plainTextToken);
      setTokenName('');
      await loadApiTokens(selectedProjectId);
    } catch (err) {
      setTokenFeedback({ ok: false, text: formatError(err) });
    }
  };

  const getCiSnippet = (tab: 'github' | 'gitlab' | 'jenkins', pid: string) => {
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://tms.example.com';
    const projectPlaceholder = pid || '<PROJECT_ID>';
    if (tab === 'github') {
      return `- name: Run Playwright tests\n  run: npx playwright test --reporter=json > playwright-report.json\n  continue-on-error: true\n\n- name: Upload results to Testfed\n  if: always()\n  env:\n    TESTFED_URL: ${origin}\n    TESTFED_PROJECT_ID: ${projectPlaceholder}\n    TESTFED_API_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}\n    TESTFED_REPORT_PATH: playwright-report.json\n  run: node scripts/testfed-playwright-upload.mjs`;
    }
    if (tab === 'gitlab') {
      return `playwright_e2e:\n  stage: test\n  script:\n    - npx playwright test --reporter=json > playwright-report.json || TEST_EXIT=$?\n    - node scripts/testfed-playwright-upload.mjs\n    - exit \${TEST_EXIT:-0}\n  variables:\n    TESTFED_URL: "${origin}"\n    TESTFED_PROJECT_ID: "${projectPlaceholder}"\n    TESTFED_REPORT_PATH: "playwright-report.json"\n  # Store TESTFED_API_TOKEN as a masked CI/CD variable`;
    }
    return `stage('E2E Playwright') {\n  steps {\n    sh 'npx playwright test --reporter=json > playwright-report.json'\n  }\n  post {\n    always {\n      withCredentials([string(credentialsId: 'testfed-api-token', variable: 'TESTFED_API_TOKEN')]) {\n        withEnv([\n          "TESTFED_URL=${origin}",\n          "TESTFED_PROJECT_ID=${projectPlaceholder}",\n          "TESTFED_REPORT_PATH=playwright-report.json"\n        ]) {\n          sh 'node scripts/testfed-playwright-upload.mjs'\n        }\n      }\n    }\n  }\n}`;
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setGeneratedLink(null);
    setCopiedLink(false);
    try {
      if (createUserMode === 'invite') {
        const res = await api.inviteUser({ email, displayName, role });
        setGeneratedLink({
          url: res.inviteUrl,
          emailSent: res.emailSent,
          emailError: res.emailError,
          label: t('inviteLinkCreated'),
        });
      } else {
        await api.createUser({ email, displayName, password, role });
      }
      setEmail('');
      setDisplayName('');
      setPassword('');
      await loadBase();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleResendInvite = async (target: PublicUser) => {
    setError(null);
    setGeneratedLink(null);
    setCopiedLink(false);
    try {
      const res = await api.resendUserInvite(target.id);
      setGeneratedLink({
        url: res.inviteUrl,
        emailSent: res.emailSent,
        emailError: res.emailError,
        label: t('inviteLinkCreated'),
      });
      await loadBase();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleCreateResetLink = async (target: PublicUser) => {
    setError(null);
    setGeneratedLink(null);
    setCopiedLink(false);
    try {
      const res = await api.createUserResetLink(target.id);
      setGeneratedLink({
        url: res.resetUrl,
        emailSent: res.emailSent,
        emailError: res.emailError,
        label: t('resetLinkCreated'),
      });
      await loadBase();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword !== confirmNewPassword) {
      setPwFeedback({ ok: false, text: t('passwordsMismatch') });
      return;
    }
    try {
      await api.changePassword({ currentPassword: curPassword, newPassword });
      setCurPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwFeedback({ ok: true, text: t('passwordChangedSuccess') });
    } catch (err) {
      setPwFeedback({ ok: false, text: formatError(err) });
    }
  };

  const toggleUserActive = async (target: PublicUser) => {
    setError(null);
    try {
      await api.updateUser(target.id, { isActive: !target.isActive });
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCreateIntegration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId) return;
    setIntFeedback(null);
    try {
      await api.createIntegration(selectedProjectId, {
        provider,
        name: intName,
        baseUrl: intUrl,
        authType: intAuthType,
        credentials: intCreds,
        defaultProjectKey: intDefaultKey,
      });
      setIntName('');
      setIntUrl('');
      setIntCreds('');
      setIntDefaultKey('');
      setIntFeedback({ ok: true, text: t('integrationSaved') });
      await loadIntegrations(selectedProjectId);
    } catch (err) {
      setIntFeedback({ ok: false, text: err instanceof Error ? err.message : 'Error' });
    }
  };

  const handleTestIntegration = async (id: string) => {
    setIntFeedback(null);
    setTestingId(id);
    try {
      const res = await api.testIntegration(id);
      setIntFeedback({
        ok: res.ok,
        text: `${res.ok ? 'OK' : 'Error'}: ${res.message ?? ''}`,
      });
    } catch (err) {
      setIntFeedback({ ok: false, text: err instanceof Error ? err.message : 'Test failed' });
    } finally {
      setTestingId(null);
    }
  };

  const handleToggleIntegration = async (item: ProjectIntegration) => {
    setIntFeedback(null);
    try {
      await api.updateIntegration(item.id, { isEnabled: !item.isEnabled });
      await loadIntegrations(selectedProjectId);
    } catch (err) {
      setIntFeedback({ ok: false, text: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t('settings')}</h1>

      {/* System info */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>{t('systemInfo')}</span>
        </div>
        {health && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="p-3 rounded-lg bg-slate-50">
              <div className="text-xs text-slate-500">{t('version')}</div>
              <div className="font-mono font-semibold">{health.version}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50">
              <div className="text-xs text-slate-500">{t('dbDialect')}</div>
              <div className="font-mono font-semibold uppercase">{health.dbDialect}</div>
            </div>
            <div className="p-3 rounded-lg bg-slate-50">
              <div className="text-xs text-slate-500">{t('authMode')}</div>
              <div className="font-mono font-semibold">{health.authMode}</div>
            </div>
          </div>
        )}
      </div>

      {/* Backup & Recovery (Admin only) */}
      {isAdmin && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              <Download className="w-4 h-4 text-indigo-600" />
              <span>{t('backupTitle')}</span>
            </div>
            <p className="text-xs text-slate-500">
              {t('backupHint')}{' '}
              <code className="px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[11px] text-slate-700">
                pnpm backup
              </code>
            </p>
          </div>
          <a
            href={api.backupDownloadUrl()}
            download
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>{t('backupDownloadBtn')}</span>
          </a>
        </div>
      )}

      {/* Self-service password change (multi-user) */}
      {health?.authMode === 'multi-user' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <span>{t('changePasswordTitle')}</span>
          </div>
          {pwFeedback && (
            <div
              className={`p-2.5 rounded-lg border text-xs ${
                pwFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {pwFeedback.text}
            </div>
          )}
          <form onSubmit={handleChangeOwnPassword} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('currentPassword')} *
              </label>
              <input
                type="password"
                required
                value={curPassword}
                onChange={(e) => setCurPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('newPassword')} *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('confirmPassword')} *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              {t('changePasswordBtn')}
            </button>
          </form>
        </div>
      )}

      {/* Live YouTrack & Jira Integrations */}
      {canManageIntegrations && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              <Link2 className="w-4 h-4 text-indigo-600" />
              <span>{t('integrationsTitle')}</span>
            </div>
            {projects.length > 0 && (
              <AppSelect
                size="sm"
                value={selectedProjectId}
                onValueChange={setSelectedProjectId}
                options={projects.map((p) => ({
                  value: p.id,
                  label: `${p.key} — ${p.name}`,
                }))}
                className="w-56"
              />
            )}
          </div>

          {projects.length === 0 ? (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-600">
                {t('noProjectsForIntegrations')}
              </p>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('/projects')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
                >
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>{t('goToProjects')}</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {intFeedback && (
                <div
                  className={`p-2.5 rounded-lg border text-xs ${
                    intFeedback.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {intFeedback.text}
                </div>
              )}

              <div className="text-xs text-slate-500">
                {provider === 'youtrack'
                  ? t('integrationHintYoutrack')
                  : t('integrationHintJira')}
              </div>

              <form
                onSubmit={handleCreateIntegration}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationProvider')}
                  </label>
                  <AppSelect
                    value={provider}
                    onValueChange={(val) => {
                      const next = val as 'youtrack' | 'jira';
                      setProvider(next);
                      if (next === 'youtrack') setIntAuthType('bearer');
                    }}
                    options={[
                      { value: 'youtrack', label: 'YouTrack' },
                      { value: 'jira', label: 'Jira (Server / Cloud)' },
                    ]}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationName')} *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder={t('integrationNamePlaceholder')}
                    value={intName}
                    onChange={(e) => setIntName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationUrl')} *
                  </label>
                  <input
                    type="url"
                    required
                    placeholder={t('integrationUrlPlaceholder')}
                    value={intUrl}
                    onChange={(e) => setIntUrl(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationAuthType')}
                  </label>
                  <AppSelect
                    value={intAuthType}
                    onValueChange={(val) => setIntAuthType(val as 'bearer' | 'basic')}
                    options={[
                      { value: 'bearer', label: 'Bearer Token (YouTrack / Jira PAT)' },
                      { value: 'basic', label: 'Basic email:token (Jira Cloud)' },
                    ]}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationCreds')} *
                  </label>
                  <input
                    type="password"
                    required
                    placeholder={t('integrationCredsPlaceholder')}
                    value={intCreds}
                    onChange={(e) => setIntCreds(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t('integrationDefaultKey')} *
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      placeholder={t('integrationDefaultKeyPlaceholder')}
                      value={intDefaultKey}
                      onChange={(e) => setIntDefaultKey(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-sm flex-1 min-w-0"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer shrink-0"
                    >
                      {t('integrationAdd')}
                    </button>
                  </div>
                </div>
              </form>

              {integrations.length > 0 && (
                <div className="divide-y divide-slate-100 text-sm">
                  {integrations.map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="uppercase text-[11px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 mr-2">
                          {item.provider}
                        </span>
                        <span className="font-medium text-slate-900">{item.name}</span>{' '}
                        <span className="text-xs text-slate-500">
                          ({item.baseUrl} · {item.defaultProjectKey})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleIntegration(item)}
                          className={`px-2 py-1 rounded text-xs font-medium border cursor-pointer ${
                            item.isEnabled
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                              : 'bg-slate-100 border-slate-200 text-slate-500'
                          }`}
                        >
                          {item.isEnabled ? t('integrationEnabled') : t('integrationDisabled')}
                        </button>
                        <button
                          type="button"
                          disabled={testingId === item.id}
                          onClick={() => handleTestIntegration(item.id)}
                          className="flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                        >
                          <PlugZap className="w-3.5 h-3.5" />
                          <span>{testingId === item.id ? '...' : t('integrationTest')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteIntId(item.id)}
                          className="p-1.5 rounded border border-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* CI / Automation API Tokens & Snippets */}
      {canManageIntegrations && projects.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
                <Terminal className="w-4 h-4 text-indigo-600" />
                <span>{t('apiTokensTitle')}</span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">{t('apiTokensSubtitle')}</p>
            </div>
            <AppSelect
              size="sm"
              value={selectedProjectId}
              onValueChange={setSelectedProjectId}
              options={projects.map((p) => ({
                value: p.id,
                label: `${p.key} — ${p.name}`,
              }))}
              className="w-56"
            />
          </div>

          {tokenFeedback && (
            <div
              className={`p-2.5 rounded-lg text-xs border ${
                tokenFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-700'
              }`}
            >
              {tokenFeedback.text}
            </div>
          )}

          {createdPlainToken && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="text-xs font-medium text-emerald-900">
                {t('apiTokenCreatedWarning')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-white border border-emerald-200 font-mono text-xs text-slate-900 break-all">
                  {createdPlainToken}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(createdPlainToken);
                    setCopiedToken(true);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 cursor-pointer shrink-0"
                >
                  {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedToken ? t('apiTokenCopied') : t('apiTokenCopyBtn')}</span>
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleCreateApiToken} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('apiTokenNameLabel')} *
              </label>
              <input
                type="text"
                required
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder={t('apiTokenNamePlaceholder')}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('apiTokenExpiryLabel')}
              </label>
              <AppSelect
                value={tokenExpiry}
                onValueChange={(val) => setTokenExpiry(val as 'never' | '30' | '90' | '365')}
                options={[
                  { value: 'never', label: t('apiTokenExpiryNever') },
                  { value: '30', label: `30 ${t('apiTokenExpiryDays')}` },
                  { value: '90', label: `90 ${t('apiTokenExpiryDays')}` },
                  { value: '365', label: `365 ${t('apiTokenExpiryDays')}` },
                ]}
                className="w-full"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              {t('apiTokenCreateBtn')}
            </button>
          </form>

          {apiTokens.length === 0 ? (
            <p className="text-xs text-slate-500">{t('apiTokenEmpty')}</p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {apiTokens.map((tok) => (
                <div
                  key={tok.id}
                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">{tok.name}</span>
                      <code className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono">
                        {tok.tokenPrefix}••••
                      </code>
                      {tok.revokedAt && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-medium">
                          {t('apiTokenRevoked')}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {t('apiTokenLastUsed')}:{' '}
                      {tok.lastUsedAt
                        ? new Date(tok.lastUsedAt).toLocaleString()
                        : t('apiTokenNeverUsed')}
                      {tok.expiresAt && ` · exp: ${new Date(tok.expiresAt).toLocaleDateString()}`}
                    </div>
                  </div>
                  {!tok.revokedAt && (
                    <button
                      type="button"
                      onClick={() => setConfirmRevokeTokenId(tok.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('apiTokenRevokeBtn')}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800">{t('ciSnippetsTitle')}</div>
                <div className="text-[11px] text-slate-500">{t('ciSnippetsHint')}</div>
              </div>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                {(['github', 'gitlab', 'jenkins'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setCiSnippetTab(tab);
                      setCopiedSnippet(false);
                    }}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      ciSnippetTab === tab
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600'
                    }`}
                  >
                    {tab === 'github' ? 'GitHub Actions' : tab === 'gitlab' ? 'GitLab CI' : 'Jenkins'}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <pre className="p-3 rounded-lg bg-slate-900 text-slate-100 font-mono text-[11px] overflow-x-auto leading-relaxed">
                {getCiSnippet(ciSnippetTab, selectedProjectId)}
              </pre>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(getCiSnippet(ciSnippetTab, selectedProjectId));
                  setCopiedSnippet(true);
                }}
                className="absolute top-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[11px] cursor-pointer"
              >
                {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSnippet ? t('apiTokenCopied') : t('apiTokenCopyBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Users & Roles */}
      {isAdmin && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900">
              <UserPlus className="w-4 h-4 text-indigo-600" />
              <span>{t('usersManagement')}</span>
            </div>
            {health?.authMode === 'multi-user' && (
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-medium ${
                    smtpConfigured
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  <Mail className="w-3 h-3 inline mr-1" />
                  {smtpConfigured ? t('smtpActiveBadge') : t('smtpManualLinkBadge')}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setCreateUserMode('invite')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      createUserMode === 'invite'
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600'
                    }`}
                  >
                    {t('inviteModeTab')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateUserMode('manual')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      createUserMode === 'manual'
                        ? 'bg-white text-slate-900 shadow-xs font-medium'
                        : 'text-slate-600'
                    }`}
                  >
                    {t('manualModeTab')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {health?.authMode === 'single-user' && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              {t('singleUserNote')}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded bg-rose-50 text-rose-700 text-xs">{error}</div>
          )}

          {generatedLink && (
            <div className="p-3 rounded-lg bg-indigo-50 border border-indigo-200 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-indigo-900">{generatedLink.label}</span>
                <span className={generatedLink.emailSent ? 'text-emerald-700' : 'text-amber-800'}>
                  {generatedLink.emailSent
                    ? t('emailDeliveredNote')
                    : generatedLink.emailError
                      ? `${t('emailFailedNote')}: ${generatedLink.emailError}`
                      : t('emailCopyManuallyNote')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={generatedLink.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 px-2.5 py-1.5 rounded border border-indigo-200 bg-white font-mono text-xs text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedLink.url);
                    setCopiedLink(true);
                  }}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-indigo-600 text-white font-medium hover:bg-indigo-700 cursor-pointer shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedLink ? t('copied') : t('copyLink')}</span>
                </button>
              </div>
            </div>
          )}

          <form
            onSubmit={handleCreateUser}
            className={`grid grid-cols-1 gap-2 items-end ${
              createUserMode === 'invite' && health?.authMode === 'multi-user'
                ? 'sm:grid-cols-4'
                : 'sm:grid-cols-5'
            }`}
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('email')} *</label>
              <input
                type="email"
                required
                placeholder={t('placeholderEmail')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('displayName')} *
              </label>
              <input
                type="text"
                required
                placeholder={t('placeholderDisplayName')}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            {(createUserMode === 'manual' || health?.authMode !== 'multi-user') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('password')} *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  placeholder={t('placeholderPasswordMin8')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{t('role')}</label>
              <AppSelect
                value={role}
                onValueChange={(val) => setRole(val as UserRole)}
                options={[
                  { value: 'admin', label: tRole('admin') },
                  { value: 'lead', label: tRole('lead') },
                  { value: 'tester', label: tRole('tester') },
                  { value: 'viewer', label: tRole('viewer') },
                ]}
                className="w-full"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              {createUserMode === 'invite' && health?.authMode === 'multi-user'
                ? t('sendInviteBtn')
                : t('addUser')}
            </button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3">{t('displayName')}</th>
                  <th className="py-2 pr-3">{t('email')}</th>
                  <th className="py-2 pr-3">{t('role')}</th>
                  <th className="py-2 pr-3">{t('status')}</th>
                  <th className="py-2 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 pr-3 font-medium">{u.displayName}</td>
                    <td className="py-2 pr-3 text-slate-600">{u.email}</td>
                    <td className="py-2 pr-3 text-xs font-semibold text-indigo-700">
                      {tRole(u.role)}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs ${
                          u.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {u.isActive ? t('active') : t('inactive')}
                      </span>
                    </td>
                    <td className="py-2 text-right space-x-3">
                      {health?.authMode === 'multi-user' && u.id !== user.id && (
                        <>
                          {!u.isActive ? (
                            <button
                              type="button"
                              onClick={() => handleResendInvite(u)}
                              className="text-xs text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                            >
                              {t('resendInviteBtn')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleCreateResetLink(u)}
                              className="text-xs text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                            >
                              {t('resetLinkBtn')}
                            </button>
                          )}
                        </>
                      )}
                      {u.id !== user.id && (
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className="text-xs text-slate-600 hover:text-indigo-700 underline cursor-pointer"
                        >
                          {u.isActive ? t('disableUser') : t('enableUser')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Audit log */}
      {isAdmin && audit.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
          <h2 className="font-semibold text-sm text-slate-900">{t('auditLog')}</h2>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
            {audit.map((ev) => (
              <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-slate-800">{ev.action}</span>{' '}
                  <span className="text-slate-500">
                    ({ev.entityType}
                    {ev.entityId ? `:${ev.entityId.slice(0, 8)}` : ''})
                  </span>
                </div>
                <span className="text-slate-400 shrink-0">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteIntId !== null}
        title={t('confirmDeleteTitle')}
        message={t('confirmDeleteIntegration')}
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirmDeleteIntId(null)}
        onConfirm={async () => {
          if (!confirmDeleteIntId) return;
          await api.deleteIntegration(confirmDeleteIntId);
          setConfirmDeleteIntId(null);
          await loadIntegrations(selectedProjectId);
        }}
      />

      <ConfirmModal
        open={confirmRevokeTokenId !== null}
        title={t('confirmDeleteTitle')}
        message={t('apiTokenConfirmRevoke')}
        confirmLabel={t('apiTokenRevokeBtn')}
        cancelLabel={t('cancel')}
        onCancel={() => setConfirmRevokeTokenId(null)}
        onConfirm={async () => {
          if (!confirmRevokeTokenId) return;
          await api.revokeApiToken(selectedProjectId, confirmRevokeTokenId);
          setConfirmRevokeTokenId(null);
          await loadApiTokens(selectedProjectId);
        }}
      />
    </div>
  );
}
