import React, { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Copy, Download, FolderKanban, KeyRound, Link2, Mail, PlugZap, Shield, ShieldCheck, SlidersHorizontal, Terminal, Trash2, UserPlus } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { AppSelect, Button, Card, Dialog, Input } from '../components/ui';
import { useI18n, type TranslationKey } from '../i18n';
import {
  ALL_PERMISSIONS,
  can,
  type AuditEvent,
  type AutomationAlertChannel,
  type AutomationAlertWebhookSummary,
  type CustomFieldType,
  type HealthResponse,
  type Permission,
  type Project,
  type ProjectApiTokenSummary,
  type ProjectCustomField,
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
  const [alerts, setAlerts] = useState<AutomationAlertWebhookSummary[]>([]);
  const [alertName, setAlertName] = useState('');
  const [alertChannel, setAlertChannel] = useState<AutomationAlertChannel>('slack');
  const [alertTarget, setAlertTarget] = useState('');
  const [alertChatId, setAlertChatId] = useState('');
  const [alertBranch, setAlertBranch] = useState('');
  const [alertMinPass, setAlertMinPass] = useState('');
  const [alertTriggerFail, setAlertTriggerFail] = useState(true);
  const [alertTriggerRunClosed, setAlertTriggerRunClosed] = useState(false);
  const [alertFeedback, setAlertFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [testingAlertId, setTestingAlertId] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [tokenFeedback, setTokenFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRevokeTokenId, setConfirmRevokeTokenId] = useState<string | null>(null);
  const [ciSnippetTab, setCiSnippetTab] = useState<'github' | 'gitlab' | 'jenkins'>('github');
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [customFields, setCustomFields] = useState<ProjectCustomField[]>([]);
  const [cfName, setCfName] = useState('');
  const [cfType, setCfType] = useState<CustomFieldType>('text');
  const [cfOptions, setCfOptions] = useState('');
  const [cfSaving, setCfSaving] = useState(false);

  const [rolePermissionsMap, setRolePermissionsMap] = useState<Record<UserRole, Permission[]> | null>(null);
  const [rbacSavingRole, setRbacSavingRole] = useState<UserRole | null>(null);
  const [rbacFeedback, setRbacFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [editingPermsUser, setEditingPermsUser] = useState<PublicUser | null>(null);
  const [permAllowDraft, setPermAllowDraft] = useState<Permission[]>([]);
  const [permDenyDraft, setPermDenyDraft] = useState<Permission[]>([]);
  const [savingUserPerms, setSavingUserPerms] = useState(false);

  const isAdmin = can(user, 'users.manage');
  const canManageIntegrations = can(user, 'integrations.manage');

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

  const loadAlerts = useCallback(async (pid: string) => {
    if (!pid) {
      setAlerts([]);
      return;
    }
    try {
      const res = await api.listAutomationAlerts(pid);
      setAlerts(res.alerts);
    } catch {
      setAlerts([]);
    }
  }, []);

  const loadCustomFields = useCallback(async (pid: string) => {
    if (!pid) {
      setCustomFields([]);
      return;
    }
    try {
      const res = await api.listCustomFields(pid);
      setCustomFields(res.fields);
    } catch {
      setCustomFields([]);
    }
  }, []);

  const loadBase = useCallback(async () => {
    const [h, pRes] = await Promise.all([api.getHealth(), api.listProjects()]);
    setHealth(h);
    setProjects(pRes.projects);
    setSelectedProjectId((prev) => prev || pRes.projects[0]?.id || '');

    if (isAdmin) {
      const [uRes, aRes, rbacRes] = await Promise.all([
        api.listUsers(),
        api.listAudit(50),
        api.getRbacRoles().catch(() => null),
      ]);
      setUsers(uRes.users);
      setSmtpConfigured(Boolean(uRes.smtpConfigured));
      setAudit(aRes.events);
      if (rbacRes) {
        setRolePermissionsMap(rbacRes.roles);
      }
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
        void loadAlerts(selectedProjectId);
        void loadCustomFields(selectedProjectId);
      }
    } else {
      setIntegrations([]);
      setApiTokens([]);
      setAlerts([]);
      setCustomFields([]);
    }
  }, [selectedProjectId, canManageIntegrations, loadIntegrations, loadApiTokens, loadAlerts, loadCustomFields]);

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
      return `- name: Run Playwright tests\n  run: npx playwright test --reporter=json > playwright-report.json\n  continue-on-error: true\n\n- name: Upload results to Testfed\n  if: always()\n  env:\n    TESTFED_URL: ${origin}\n    TESTFED_PROJECT_ID: ${projectPlaceholder}\n    TESTFED_API_TOKEN: \${{ secrets.TESTFED_API_TOKEN }}\n    TESTFED_REPORT_PATH: playwright-report.json\n    # TESTFED_RUN_ID: "<manual-run-uuid>"\n  run: curl -fsSL "$TESTFED_URL/api/v1/automation/uploader.mjs" | node`;
    }
    if (tab === 'gitlab') {
      return `playwright_e2e:\n  stage: test\n  script:\n    - npx playwright test --reporter=json > playwright-report.json || TEST_EXIT=$?\n    - curl -fsSL "$TESTFED_URL/api/v1/automation/uploader.mjs" | node\n    - exit \${TEST_EXIT:-0}\n  variables:\n    TESTFED_URL: "${origin}"\n    TESTFED_PROJECT_ID: "${projectPlaceholder}"\n    TESTFED_REPORT_PATH: "playwright-report.json"\n    # TESTFED_RUN_ID: "<manual-run-uuid>"\n  # Store TESTFED_API_TOKEN as a masked CI/CD variable`;
    }
    return `stage('E2E Playwright') {\n  steps {\n    sh 'npx playwright test --reporter=json > playwright-report.json'\n  }\n  post {\n    always {\n      withCredentials([string(credentialsId: 'testfed-api-token', variable: 'TESTFED_API_TOKEN')]) {\n        withEnv([\n          "TESTFED_URL=${origin}",\n          "TESTFED_PROJECT_ID=${projectPlaceholder}",\n          "TESTFED_REPORT_PATH=playwright-report.json",\n          // "TESTFED_RUN_ID=<manual-run-uuid>"\n        ]) {\n          sh 'curl -fsSL "$TESTFED_URL/api/v1/automation/uploader.mjs" | node'\n        }\n      }\n    }\n  }\n}`;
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

  const handleChangeUserRole = async (target: PublicUser, nextRole: UserRole) => {
    if (target.role === nextRole) return;
    setError(null);
    setRbacFeedback(null);
    try {
      await api.updateUser(target.id, { role: nextRole });
      setRbacFeedback({ ok: true, text: `${target.displayName}: ${t('rbacRoleUpdated')}` });
      await loadBase();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const toggleRolePermission = (targetRole: UserRole, perm: Permission) => {
    if (targetRole === 'admin' || !rolePermissionsMap) return;
    setRolePermissionsMap((prev) => {
      if (!prev) return prev;
      const current = new Set(prev[targetRole]);
      if (current.has(perm)) {
        current.delete(perm);
      } else {
        current.add(perm);
      }
      return {
        ...prev,
        [targetRole]: ALL_PERMISSIONS.filter((p) => current.has(p)),
      };
    });
  };

  const handleSaveRolePermissions = async (targetRole: UserRole) => {
    if (targetRole === 'admin' || !rolePermissionsMap) return;
    setRbacSavingRole(targetRole);
    setRbacFeedback(null);
    try {
      const res = await api.updateRolePermissions(targetRole, rolePermissionsMap[targetRole]);
      setRolePermissionsMap(res.roles);
      setRbacFeedback({ ok: true, text: `${tRole(targetRole)}: ${t('rbacSavedNote')}` });
      await loadBase();
    } catch (err) {
      setRbacFeedback({ ok: false, text: formatError(err) });
    } finally {
      setRbacSavingRole(null);
    }
  };

  const openUserPermissionsModal = (target: PublicUser) => {
    setEditingPermsUser(target);
    setPermAllowDraft(target.permissionOverrides?.allow ?? []);
    setPermDenyDraft(target.permissionOverrides?.deny ?? []);
  };

  const setUserPermOverride = (perm: Permission, mode: 'inherit' | 'allow' | 'deny') => {
    setPermAllowDraft((prev) => {
      const filtered = prev.filter((p) => p !== perm);
      return mode === 'allow' ? [...filtered, perm] : filtered;
    });
    setPermDenyDraft((prev) => {
      const filtered = prev.filter((p) => p !== perm);
      return mode === 'deny' ? [...filtered, perm] : filtered;
    });
  };

  const handleSaveUserOverrides = async () => {
    if (!editingPermsUser) return;
    setSavingUserPerms(true);
    setError(null);
    try {
      await api.updateUserPermissions(editingPermsUser.id, {
        allow: permAllowDraft,
        deny: permDenyDraft,
      });
      setEditingPermsUser(null);
      await loadBase();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setSavingUserPerms(false);
    }
  };

  const permLabel = (perm: Permission) => {
    const key = `perm_${perm.replace(/\./g, '_')}` as TranslationKey;
    return t(key);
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
      <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('settings')}</h1>

      {/* System info */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          <span>{t('systemInfo')}</span>
        </div>
        {health && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-default)]">
              <div className="text-xs text-[var(--text-muted)]">{t('version')}</div>
              <div className="font-mono font-semibold text-[var(--text-primary)]">{health.version}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-default)]">
              <div className="text-xs text-[var(--text-muted)]">{t('dbDialect')}</div>
              <div className="font-mono font-semibold uppercase text-[var(--text-primary)]">{health.dbDialect}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--surface-subtle)] border border-[var(--border-default)]">
              <div className="text-xs text-[var(--text-muted)]">{t('authMode')}</div>
              <div className="font-mono font-semibold text-[var(--text-primary)]">{health.authMode}</div>
            </div>
          </div>
        )}
      </Card>

      {/* Backup & Recovery (Admin only) */}
      {isAdmin && (
        <Card className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)]">
              <Download className="w-4 h-4 text-[var(--accent-text)]" />
              <span>{t('backupTitle')}</span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {t('backupHint')}{' '}
              <code className="px-1.5 py-0.5 rounded bg-[var(--surface-subtle)] border border-[var(--border-default)] font-mono text-[11px] text-[var(--text-secondary)]">
                pnpm backup
              </code>
            </p>
          </div>
          <a
            href={api.backupDownloadUrl()}
            download
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs sm:text-sm font-medium shrink-0 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>{t('backupDownloadBtn')}</span>
          </a>
        </Card>
      )}

      {/* Self-service password change (multi-user) */}
      {health?.authMode === 'multi-user' && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)]">
            <KeyRound className="w-4 h-4 text-[var(--accent-text)]" />
            <span>{t('changePasswordTitle')}</span>
          </div>
          {pwFeedback && (
            <div
              className={`p-2.5 rounded-lg border text-xs ${
                pwFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
              }`}
            >
              {pwFeedback.text}
            </div>
          )}
          <form onSubmit={handleChangeOwnPassword} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('currentPassword')} *
              </label>
              <Input
                type="password"
                required
                value={curPassword}
                onChange={(e) => setCurPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('newPassword')} *
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('confirmPassword')} *
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary">
              {t('changePasswordBtn')}
            </Button>
          </form>
        </Card>
      )}

      {/* Live YouTrack & Jira Integrations */}
      {canManageIntegrations && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
              <Link2 className="w-4 h-4 text-[var(--accent-text)]" />
              <span>{t('integrationsTitle')}</span>
            </div>
            {projects.length > 0 && (
              <AppSelect
                size="sm"
                align="end"
                value={selectedProjectId}
                onValueChange={setSelectedProjectId}
                options={projects.map((p) => ({
                  value: p.id,
                  label: `${p.key} — ${p.name}`,
                }))}
                className="w-full sm:w-64"
              />
            )}
          </div>

          {projects.length === 0 ? (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {t('noProjectsForIntegrations')}
              </p>
              {onNavigate && (
                <Button size="sm" variant="primary" onClick={() => onNavigate('/projects')}>
                  <FolderKanban className="w-3.5 h-3.5" />
                  <span>{t('goToProjects')}</span>
                </Button>
              )}
            </div>
          ) : (
            <>
              {intFeedback && (
                <div
                  className={`p-2.5 rounded-lg border text-xs ${
                    intFeedback.ok
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {intFeedback.text}
                </div>
              )}

              <div className="text-xs text-slate-500 dark:text-slate-400">
                {provider === 'youtrack'
                  ? t('integrationHintYoutrack')
                  : t('integrationHintJira')}
              </div>

              <form
                onSubmit={handleCreateIntegration}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
              >
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('integrationName')} *
                  </label>
                  <Input
                    type="text"
                    required
                    placeholder={t('integrationNamePlaceholder')}
                    value={intName}
                    onChange={(e) => setIntName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('integrationUrl')} *
                  </label>
                  <Input
                    type="url"
                    required
                    placeholder={t('integrationUrlPlaceholder')}
                    value={intUrl}
                    onChange={(e) => setIntUrl(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('integrationCreds')} *
                  </label>
                  <Input
                    type="password"
                    required
                    placeholder={t('integrationCredsPlaceholder')}
                    value={intCreds}
                    onChange={(e) => setIntCreds(e.target.value)}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {t('integrationDefaultKey')} *
                  </label>
                  <div className="flex gap-2">
                    <Input
                      type="text"
                      required
                      placeholder={t('integrationDefaultKeyPlaceholder')}
                      value={intDefaultKey}
                      onChange={(e) => setIntDefaultKey(e.target.value)}
                      className="flex-1"
                    />
                    <Button type="submit" variant="primary">
                      {t('integrationAdd')}
                    </Button>
                  </div>
                </div>
              </form>

              {integrations.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {integrations.map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <span className="uppercase text-[11px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 mr-2">
                          {item.provider}
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100">{item.name}</span>{' '}
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          ({item.baseUrl} · {item.defaultProjectKey})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleIntegration(item)}
                          className={`px-2 py-1 rounded text-xs font-medium border cursor-pointer ${
                            item.isEnabled
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {item.isEnabled ? t('integrationEnabled') : t('integrationDisabled')}
                        </button>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={testingId === item.id}
                          onClick={() => handleTestIntegration(item.id)}
                        >
                          <PlugZap className="w-3.5 h-3.5" />
                          <span>{testingId === item.id ? '...' : t('integrationTest')}</span>
                        </Button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteIntId(item.id)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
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
        </Card>
      )}

      {/* CI / Automation API Tokens & Snippets */}
      {canManageIntegrations && projects.length > 0 && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
                <Terminal className="w-4 h-4 text-[var(--accent-text)]" />
                <span>{t('apiTokensTitle')}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('apiTokensSubtitle')}</p>
            </div>
            <AppSelect
              size="sm"
              align="end"
              value={selectedProjectId}
              onValueChange={setSelectedProjectId}
              options={projects.map((p) => ({
                value: p.id,
                label: `${p.key} — ${p.name}`,
              }))}
              className="w-full sm:w-64"
            />
          </div>

          {tokenFeedback && (
            <div
              className={`p-2.5 rounded-lg text-xs border ${
                tokenFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {tokenFeedback.text}
            </div>
          )}

          {createdPlainToken && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 space-y-2">
              <div className="text-xs font-medium text-emerald-900 dark:text-emerald-200">
                {t('apiTokenCreatedWarning')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-500/30 font-mono text-xs text-slate-900 dark:text-slate-100 break-all">
                  {createdPlainToken}
                </code>
                <Button
                  size="sm"
                  variant="success"
                  onClick={() => {
                    void navigator.clipboard?.writeText(createdPlainToken);
                    setCopiedToken(true);
                  }}
                >
                  {copiedToken ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedToken ? t('apiTokenCopied') : t('apiTokenCopyBtn')}</span>
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={handleCreateApiToken} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('apiTokenNameLabel')} *
              </label>
              <Input
                type="text"
                required
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder={t('apiTokenNamePlaceholder')}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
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
            <Button type="submit" variant="primary">
              {t('apiTokenCreateBtn')}
            </Button>
          </form>

          {apiTokens.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('apiTokenEmpty')}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
              {apiTokens.map((tok) => (
                <div
                  key={tok.id}
                  className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{tok.name}</span>
                      <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono">
                        {tok.tokenPrefix}••••
                      </code>
                      {tok.revokedAt && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-medium">
                          {t('apiTokenRevoked')}
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5">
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
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('apiTokenRevokeBtn')}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">{t('ciSnippetsTitle')}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('ciSnippetsHint')}</div>
              </div>
              <div className="uikit-segmented text-xs">
                {(['github', 'gitlab', 'jenkins'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setCiSnippetTab(tab);
                      setCopiedSnippet(false);
                    }}
                    className={`px-2.5 py-1 cursor-pointer ${
                      ciSnippetTab === tab
                        ? 'uikit-segment-active'
                        : 'uikit-segment text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {tab === 'github' ? 'GitHub Actions' : tab === 'gitlab' ? 'GitLab CI' : 'Jenkins'}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <pre className="p-3 rounded-xl bg-black/[0.04] dark:bg-black/35 border border-[var(--border-default)] text-[var(--text-primary)] font-mono text-[11px] overflow-x-auto leading-relaxed">
                {getCiSnippet(ciSnippetTab, selectedProjectId)}
              </pre>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(getCiSnippet(ciSnippetTab, selectedProjectId));
                  setCopiedSnippet(true);
                }}
                className="absolute top-2 right-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-card)] border border-[var(--border-default)] text-[var(--text-primary)] text-[11px] cursor-pointer"
              >
                {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSnippet ? t('apiTokenCopied') : t('apiTokenCopyBtn')}</span>
              </button>
            </div>
          </div>
        </Card>
      )}

      {/* Project Custom Fields */}
      {canManageIntegrations && projects.length > 0 && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div>
            <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
              <SlidersHorizontal className="w-4 h-4 text-[var(--accent-text)]" />
              <span>{t('customFieldsTitle')}</span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('customFieldsSubtitle')}
            </p>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedProjectId || !cfName.trim()) return;
              setCfSaving(true);
              try {
                const options =
                  cfType === 'select'
                    ? cfOptions
                        .split(',')
                        .map((o) => o.trim())
                        .filter(Boolean)
                    : [];
                const res = await api.createCustomField(selectedProjectId, {
                  name: cfName.trim(),
                  fieldType: cfType,
                  options,
                });
                setCustomFields((prev) => [...prev, res.field]);
                setCfName('');
                setCfOptions('');
              } finally {
                setCfSaving(false);
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('customFieldNameLabel')} *
              </label>
              <Input
                uiSize="sm"
                required
                value={cfName}
                onChange={(e) => setCfName(e.target.value)}
                placeholder={t('customFieldNamePlaceholder')}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('customFieldTypeLabel')}
              </label>
              <AppSelect
                size="sm"
                className="w-full"
                value={cfType}
                onValueChange={(v) => setCfType(v as CustomFieldType)}
                options={[
                  { value: 'text', label: t('customFieldType_text') },
                  { value: 'select', label: t('customFieldType_select') },
                  { value: 'url', label: t('customFieldType_url') },
                  { value: 'boolean', label: t('customFieldType_boolean') },
                ]}
              />
            </div>
            {cfType === 'select' ? (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('customFieldOptionsLabel')}
                </label>
                <Input
                  uiSize="sm"
                  value={cfOptions}
                  onChange={(e) => setCfOptions(e.target.value)}
                  placeholder={t('customFieldOptionsPlaceholder')}
                />
              </div>
            ) : (
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" variant="primary" disabled={cfSaving}>
                  {t('customFieldAddBtn')}
                </Button>
              </div>
            )}
            {cfType === 'select' && (
              <div className="sm:col-span-6 flex justify-end">
                <Button type="submit" size="sm" variant="primary" disabled={cfSaving}>
                  {t('customFieldAddBtn')}
                </Button>
              </div>
            )}
          </form>

          {customFields.length === 0 ? (
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {t('customFieldsEmpty')}
            </div>
          ) : (
            <div className="space-y-1.5">
              {customFields.map((cf) => (
                <div
                  key={cf.id}
                  className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {cf.name}
                    </span>
                    <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                      {cf.fieldKey}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {t(`customFieldType_${cf.fieldType}` as 'customFieldType_text')}
                    </span>
                    {cf.options.length > 0 && (
                      <span className="text-slate-500 dark:text-slate-400">
                        ({cf.options.join(', ')})
                      </span>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      await api.deleteCustomField(cf.id);
                      setCustomFields((prev) => prev.filter((item) => item.id !== cf.id));
                    }}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* CI Alert Webhooks (Slack / Telegram / Generic) */}
      {canManageIntegrations && projects.length > 0 && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <Bell className="w-4 h-4 text-[var(--accent-text)]" />
                <span>{t('alertsTitle')}</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t('alertsSubtitle')}</p>
            </div>
          </div>

          {alertFeedback && (
            <div
              className={`p-3 rounded-lg text-xs border ${
                alertFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {alertFeedback.text}
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!selectedProjectId || !alertName.trim() || !alertTarget.trim()) return;
              setAlertFeedback(null);
              try {
                const parsedMin = alertMinPass.trim() ? Number(alertMinPass.trim()) : null;
                await api.createAutomationAlert(selectedProjectId, {
                  name: alertName.trim(),
                  channel: alertChannel,
                  targetUrl: alertTarget.trim(),
                  telegramChatId: alertChannel === 'telegram' ? alertChatId.trim() : null,
                  triggerOnFailure: alertTriggerFail,
                  triggerOnRunClosed: alertTriggerRunClosed,
                  minPassRatePct:
                    parsedMin !== null && Number.isFinite(parsedMin) ? parsedMin : null,
                  branchFilter: alertBranch.trim() || null,
                  isEnabled: true,
                });
                setAlertName('');
                setAlertTarget('');
                setAlertChatId('');
                setAlertBranch('');
                setAlertMinPass('');
                setAlertTriggerRunClosed(false);
                await loadAlerts(selectedProjectId);
              } catch (err) {
                setAlertFeedback({ ok: false, text: formatError(err) });
              }
            }}
            className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('alertsNameLabel')} *
              </label>
              <Input
                type="text"
                required
                uiSize="sm"
                value={alertName}
                onChange={(e) => setAlertName(e.target.value)}
                placeholder={t('alertsNamePlaceholder')}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('alertsChannelLabel')}
              </label>
              <AppSelect
                size="sm"
                value={alertChannel}
                onValueChange={(v) => setAlertChannel(v as AutomationAlertChannel)}
                options={[
                  { value: 'telegram', label: 'Telegram' },
                  { value: 'mattermost', label: 'Mattermost' },
                  { value: 'slack', label: 'Slack' },
                  { value: 'generic', label: 'Webhook (JSON)' },
                ]}
                className="w-full"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('alertsTargetLabel')} *
              </label>
              <Input
                type="text"
                required
                uiSize="sm"
                value={alertTarget}
                onChange={(e) => setAlertTarget(e.target.value)}
                placeholder={
                  alertChannel === 'telegram'
                    ? t('alertsTargetPlaceholderTelegram')
                    : alertChannel === 'mattermost'
                      ? t('alertsTargetPlaceholderMattermost')
                      : alertChannel === 'slack'
                        ? t('alertsTargetPlaceholderSlack')
                        : t('alertsTargetPlaceholderGeneric')
                }
              />
            </div>

            {alertChannel === 'telegram' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('alertsChatIdLabel')} *
                </label>
                <Input
                  type="text"
                  required
                  uiSize="sm"
                  value={alertChatId}
                  onChange={(e) => setAlertChatId(e.target.value)}
                  placeholder={t('alertsChatIdPlaceholder')}
                />
              </div>
            )}

            <div className={alertChannel === 'telegram' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('alertsBranchLabel')}
              </label>
              <Input
                type="text"
                uiSize="sm"
                value={alertBranch}
                onChange={(e) => setAlertBranch(e.target.value)}
                placeholder={t('alertsBranchPlaceholder')}
              />
            </div>
            <div className={alertChannel === 'telegram' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('alertsMinPassLabel')}
              </label>
              <Input
                type="number"
                min={1}
                max={100}
                uiSize="sm"
                value={alertMinPass}
                onChange={(e) => setAlertMinPass(e.target.value)}
                placeholder="90"
              />
            </div>
            <div className="sm:col-span-6 flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alertTriggerFail}
                    onChange={(e) => setAlertTriggerFail(e.target.checked)}
                  />
                  <span>{t('alertsTriggerFail')}</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alertTriggerRunClosed}
                    onChange={(e) => setAlertTriggerRunClosed(e.target.checked)}
                  />
                  <span>{t('alertsTriggerRunClosed')}</span>
                </label>
              </div>
              <Button type="submit" variant="primary" size="sm">
                {t('alertsAddBtn')}
              </Button>
            </div>
            {(alertChannel === 'telegram' || alertChannel === 'mattermost') && (
              <p className="sm:col-span-6 text-[11px] text-slate-500 dark:text-slate-400">
                {alertChannel === 'telegram' ? t('alertsHintTelegram') : t('alertsHintMattermost')}
              </p>
            )}
          </form>

          {alerts.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('alertsEmpty')}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {alerts.map((al) => (
                <div
                  key={al.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{al.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 uppercase text-[10px] font-medium">
                        {al.channel}
                      </span>
                      {al.triggerOnRunClosed && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 text-[10px] font-medium">
                          run.closed
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                          al.isEnabled
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {al.isEnabled ? t('alertsEnabled') : t('alertsDisabled')}
                      </span>
                      {al.lastStatus && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            al.lastStatus === 'ok'
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {al.lastStatus === 'ok' ? 'OK' : al.lastError || 'Error'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                      {al.targetPreview}
                      {al.branchFilter ? ` · branch=${al.branchFilter}` : ''}
                      {al.minPassRatePct !== null ? ` · minPass=${al.minPassRatePct}%` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={testingAlertId === al.id}
                      onClick={async () => {
                        setTestingAlertId(al.id);
                        setAlertFeedback(null);
                        try {
                          const res = await api.testAutomationAlert(selectedProjectId, al.id);
                          setAlertFeedback({
                            ok: res.ok,
                            text: res.ok ? `${al.name}: ${t('alertsTestOk')}` : res.error || 'Error',
                          });
                          await loadAlerts(selectedProjectId);
                        } catch (err) {
                          setAlertFeedback({ ok: false, text: formatError(err) });
                        } finally {
                          setTestingAlertId(null);
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {testingAlertId === al.id ? '...' : t('alertsTestBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.updateAutomationAlert(selectedProjectId, al.id, {
                          isEnabled: !al.isEnabled,
                        });
                        await loadAlerts(selectedProjectId);
                      }}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {al.isEnabled ? t('alertsDisabled') : t('alertsEnabled')}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteAutomationAlert(selectedProjectId, al.id);
                        await loadAlerts(selectedProjectId);
                      }}
                      className="p-1.5 rounded border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Users & Roles */}
      {isAdmin && (
        <Card className="p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm text-slate-900 dark:text-slate-100">
              <UserPlus className="w-4 h-4 text-[var(--accent-text)]" />
              <span>{t('usersManagement')}</span>
            </div>
            {health?.authMode === 'multi-user' && (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-medium border ${
                    smtpConfigured
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30'
                      : 'bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-500/30'
                  }`}
                >
                  <Mail className="w-3 h-3 inline mr-1" />
                  {smtpConfigured ? t('smtpActiveBadge') : t('smtpManualLinkBadge')}
                </span>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setCreateUserMode('invite')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                      createUserMode === 'invite'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs font-medium'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('inviteModeTab')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateUserMode('manual')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                      createUserMode === 'manual'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs font-medium'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t('manualModeTab')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {health?.authMode === 'single-user' && (
            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
              {t('singleUserNote')}
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          {generatedLink && (
            <div className="p-3 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-indigo-900 dark:text-indigo-200">{generatedLink.label}</span>
                <span className={generatedLink.emailSent ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'}>
                  {generatedLink.emailSent
                    ? t('emailDeliveredNote')
                    : generatedLink.emailError
                      ? `${t('emailFailedNote')}: ${generatedLink.emailError}`
                      : t('emailCopyManuallyNote')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  uiSize="sm"
                  type="text"
                  readOnly
                  value={generatedLink.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 font-mono text-xs"
                />
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    void navigator.clipboard?.writeText(generatedLink.url);
                    setCopiedLink(true);
                  }}
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedLink ? t('copied') : t('copyLink')}</span>
                </Button>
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
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('email')} *</label>
              <Input
                type="email"
                required
                placeholder={t('placeholderEmail')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('displayName')} *
              </label>
              <Input
                type="text"
                required
                placeholder={t('placeholderDisplayName')}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
            {(createUserMode === 'manual' || health?.authMode !== 'multi-user') && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('password')} *
                </label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  placeholder={t('placeholderPasswordMin8')}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('role')}</label>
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
            <Button type="submit" variant="primary">
              {createUserMode === 'invite' && health?.authMode === 'multi-user'
                ? t('sendInviteBtn')
                : t('addUser')}
            </Button>
          </form>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2 pr-3">{t('displayName')}</th>
                  <th className="py-2 pr-3">{t('email')}</th>
                  <th className="py-2 pr-3">{t('role')}</th>
                  <th className="py-2 pr-3">{t('status')}</th>
                  <th className="py-2 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {users.map((u) => {
                  const allowCount = u.permissionOverrides?.allow.length ?? 0;
                  const denyCount = u.permissionOverrides?.deny.length ?? 0;
                  return (
                  <tr key={u.id}>
                    <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{u.displayName}</td>
                    <td className="py-2 pr-3 text-[var(--text-secondary)]">{u.email}</td>
                    <td className="py-2 pr-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {u.id !== user.id ? (
                          <AppSelect
                            size="sm"
                            value={u.role}
                            onValueChange={(val) => void handleChangeUserRole(u, val as UserRole)}
                            options={[
                              { value: 'admin', label: tRole('admin') },
                              { value: 'lead', label: tRole('lead') },
                              { value: 'tester', label: tRole('tester') },
                              { value: 'viewer', label: tRole('viewer') },
                            ]}
                            className="w-36"
                          />
                        ) : (
                          <span className="text-xs font-semibold text-[var(--accent-text)]">
                            {tRole(u.role)}
                          </span>
                        )}
                        {(allowCount > 0 || denyCount > 0) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--accent-tint)] text-[var(--accent-text)] border border-[var(--accent-border)]">
                            {t('rbacOverridesBadge')}: +{allowCount}/-{denyCount}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs ${
                          u.isActive
                            ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                        }`}
                      >
                        {u.isActive ? t('active') : t('inactive')}
                      </span>
                    </td>
                    <td className="py-2 text-right space-x-3 whitespace-nowrap">
                      {u.role !== 'admin' && (
                        <button
                          type="button"
                          onClick={() => openUserPermissionsModal(u)}
                          className="text-xs text-[var(--accent-text)] hover:underline cursor-pointer font-medium"
                        >
                          {t('rbacUserPermsBtn')}
                        </button>
                      )}
                      {health?.authMode === 'multi-user' && u.id !== user.id && (
                        <>
                          {!u.isActive ? (
                            <button
                              type="button"
                              onClick={() => handleResendInvite(u)}
                              className="text-xs text-[var(--accent-text)] hover:underline cursor-pointer"
                            >
                              {t('resendInviteBtn')}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleCreateResetLink(u)}
                              className="text-xs text-[var(--accent-text)] hover:underline cursor-pointer"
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
                          className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-text)] underline cursor-pointer"
                        >
                          {u.isActive ? t('disableUser') : t('enableUser')}
                        </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Role Permissions Matrix */}
      {isAdmin && rolePermissionsMap && (
        <Card className="p-4 space-y-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold text-sm text-[var(--text-primary)]">
              <Shield className="w-4 h-4 text-[var(--accent-text)]" />
              <span>{t('rbacMatrixTitle')}</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{t('rbacMatrixDesc')}</p>
          </div>

          {rbacFeedback && (
            <div
              className={`p-2.5 rounded-lg border text-xs ${
                rbacFeedback.ok
                  ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-500/15 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              }`}
            >
              {rbacFeedback.text}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[var(--text-muted)] border-b border-[var(--border-default)]">
                <tr>
                  <th className="py-2 pr-4 font-semibold">{t('rbacUserPermsBtn')}</th>
                  {(['admin', 'lead', 'tester', 'viewer'] as const).map((r) => (
                    <th key={r} className="py-2 px-3 text-center font-semibold">
                      {tRole(r)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-default)]">
                {ALL_PERMISSIONS.map((perm) => (
                  <tr key={perm} className="hover:bg-[var(--surface-subtle)]">
                    <td className="py-2 pr-4">
                      <div className="font-medium text-[var(--text-primary)]">{permLabel(perm)}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]">{perm}</div>
                    </td>
                    <td className="py-2 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={true}
                        disabled
                        title={t('rbacAdminLockedHint')}
                        className="accent-[var(--accent)] opacity-60 cursor-not-allowed"
                      />
                    </td>
                    {(['lead', 'tester', 'viewer'] as const).map((r) => (
                      <td key={r} className="py-2 px-3 text-center">
                        <input
                          type="checkbox"
                          checked={rolePermissionsMap[r].includes(perm)}
                          onChange={() => toggleRolePermission(r, perm)}
                          aria-label={`${r}:${perm}`}
                          className="accent-[var(--accent)] cursor-pointer w-4 h-4"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[var(--border-default)]">
                  <td className="py-2.5 pr-4 text-[11px] text-[var(--text-muted)]">
                    {t('rbacAdminLockedHint')}
                  </td>
                  <td className="py-2.5 px-3 text-center text-[11px] text-[var(--text-muted)]">—</td>
                  {(['lead', 'tester', 'viewer'] as const).map((r) => (
                    <td key={r} className="py-2.5 px-3 text-center">
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={rbacSavingRole === r}
                        onClick={() => void handleSaveRolePermissions(r)}
                      >
                        {rbacSavingRole === r ? '...' : t('save')}
                      </Button>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </Card>
      )}

      {/* Audit log */}
      {isAdmin && audit.length > 0 && (
        <Card className="p-4 space-y-3">
          <h2 className="font-semibold text-sm text-slate-900 dark:text-slate-100">{t('auditLog')}</h2>
          <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {audit.map((ev) => (
              <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{ev.action}</span>{' '}
                  <span className="text-slate-500 dark:text-slate-400">
                    ({ev.entityType}
                    {ev.entityId ? `:${ev.entityId.slice(0, 8)}` : ''})
                  </span>
                </div>
                <span className="text-slate-400 dark:text-slate-500 shrink-0">
                  {new Date(ev.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </Card>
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

      <Dialog
        open={editingPermsUser !== null}
        onOpenChange={(next) => {
          if (!next && !savingUserPerms) setEditingPermsUser(null);
        }}
        title={
          editingPermsUser
            ? `${t('rbacUserPermsTitle')}: ${editingPermsUser.displayName}`
            : t('rbacUserPermsTitle')
        }
        description={t('rbacUserPermsHint')}
        maxWidthClass="max-w-xl"
        footer={
          <>
            <Button
              variant="outline"
              disabled={savingUserPerms}
              onClick={() => setEditingPermsUser(null)}
            >
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              disabled={savingUserPerms}
              onClick={() => void handleSaveUserOverrides()}
            >
              {savingUserPerms ? '...' : t('save')}
            </Button>
          </>
        }
      >
        {editingPermsUser && (
          <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
            {ALL_PERMISSIONS.map((perm) => {
              const mode: 'inherit' | 'allow' | 'deny' = permDenyDraft.includes(perm)
                ? 'deny'
                : permAllowDraft.includes(perm)
                  ? 'allow'
                  : 'inherit';
              const roleHas =
                rolePermissionsMap?.[editingPermsUser.role]?.includes(perm) ??
                can(editingPermsUser.role, perm);

              return (
                <div
                  key={perm}
                  className="p-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      {permLabel(perm)}
                    </div>
                    <div className="text-[10px] font-mono text-[var(--text-muted)]">
                      {perm} · {tRole(editingPermsUser.role)}: {roleHas ? '✓' : '—'}
                    </div>
                  </div>
                  <div className="uikit-segmented shrink-0 text-[11px]">
                    {(['inherit', 'allow', 'deny'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setUserPermOverride(perm, opt)}
                        className={`px-2.5 py-1 cursor-pointer ${
                          mode === opt
                            ? 'uikit-segment-active'
                            : 'uikit-segment text-[var(--text-secondary)]'
                        }`}
                      >
                        {opt === 'inherit'
                          ? t('rbacInherit')
                          : opt === 'allow'
                            ? t('rbacAllow')
                            : t('rbacDeny')}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Dialog>
    </div>
  );
}
