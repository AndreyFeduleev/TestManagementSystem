import React, { useEffect, useState } from 'react';
import { CheckCircle2, CheckSquare, KeyRound } from 'lucide-react';
import { api } from '../api';
import { Button, Card, Input } from '../components/ui';
import { useI18n } from '../i18n';
import type { AuthProvidersResponse, PublicUser } from '../types';

interface AuthPageProps {
  needsSetup: boolean;
  initialView?: 'login' | 'forgot' | 'activate' | 'reset';
  onBackToLogin?: () => void;
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthPage({
  needsSetup,
  initialView = 'login',
  onBackToLogin,
  onAuthenticated,
}: AuthPageProps) {
  const { t, formatError } = useI18n();
  const [view, setView] = useState<'login' | 'forgot' | 'activate' | 'reset'>(initialView);
  const [authModeTab, setAuthModeTab] = useState<'local' | 'ldap'>('local');
  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  const [email, setEmail] = useState('');
  const [ldapUsername, setLdapUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const [token] = useState(() => new URLSearchParams(window.location.search).get('token') ?? '');
  const [tokenState, setTokenState] = useState<'checking' | 'valid' | 'invalid'>(
    initialView === 'activate' || initialView === 'reset' ? 'checking' : 'valid',
  );
  const [tokenAccountLabel, setTokenAccountLabel] = useState<string | null>(null);

  useEffect(() => {
    setView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (view !== 'activate' && view !== 'reset') return;
    if (!token) {
      setTokenState('invalid');
      return;
    }
    setTokenState('checking');
    const purpose = view === 'activate' ? 'invite' : 'password_reset';
    api
      .inspectAuthToken(token, purpose)
      .then((res) => {
        if (res.valid) {
          setTokenState('valid');
          setTokenAccountLabel(res.displayName ? `${res.displayName} (${res.email})` : res.email ?? null);
        } else {
          setTokenState('invalid');
        }
      })
      .catch(() => setTokenState('invalid'));
  }, [view, token]);

  useEffect(() => {
    if (needsSetup || view !== 'login') return;
    const qs = new URLSearchParams(window.location.search);
    const ssoErr = qs.get('sso_error');
    if (ssoErr === 'disabled') {
      setError(t('ssoErrorDisabled'));
    } else if (ssoErr) {
      setError(t('ssoErrorFailed'));
    }
    api
      .authProviders()
      .then((res) => setProviders(res))
      .catch(() => {});
  }, [needsSetup, view, t]);

  const handleLoginOrSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = needsSetup
        ? await api.setupAdmin({ email, password, displayName })
        : authModeTab === 'ldap'
          ? await api.ldapLogin({ username: ldapUsername, password })
          : await api.login({ email, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setLoading(true);
    try {
      const res = await api.forgotPassword({ email });
      setInfoMessage(res.smtpConfigured ? t('forgotPasswordSent') : t('forgotPasswordNoSmtp'));
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleTokenPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t('passwordsMismatch'));
      return;
    }
    setLoading(true);
    try {
      const res =
        view === 'activate'
          ? await api.activateAccount({ token, password })
          : await api.resetPassword({ token, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  const goBackToLogin = () => {
    setError(null);
    setInfoMessage(null);
    setPassword('');
    setConfirmPassword('');
    setView('login');
    onBackToLogin?.();
  };

  if (!needsSetup && (view === 'activate' || view === 'reset')) {
    return (
      <Card className="max-w-md mx-auto mt-10 p-6 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <CheckSquare className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {view === 'activate' ? t('activateTitle') : t('resetPasswordTitle')}
            </h1>
            {tokenAccountLabel && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{tokenAccountLabel}</p>
            )}
          </div>
        </div>

        {tokenState === 'checking' && (
          <div className="text-sm text-slate-500 dark:text-slate-400">{t('loading')}</div>
        )}

        {tokenState === 'invalid' && (
          <div className="space-y-4">
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
              {t('tokenInvalidOrExpired')}
            </div>
            <Button variant="outline" onClick={goBackToLogin} className="w-full h-10">
              {t('backToLogin')}
            </Button>
          </div>
        )}

        {tokenState === 'valid' && (
          <form onSubmit={handleTokenPasswordSubmit} className="space-y-3.5">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
                {error}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('newPassword')}
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('confirmPassword')}
              </label>
              <Input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" disabled={loading} className="w-full h-10">
              {loading
                ? '...'
                : view === 'activate'
                  ? t('activateSubmit')
                  : t('resetPasswordSubmit')}
            </Button>
          </form>
        )}
      </Card>
    );
  }

  if (!needsSetup && view === 'forgot') {
    return (
      <Card className="max-w-md mx-auto mt-10 p-6 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <KeyRound className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">{t('forgotPasswordTitle')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">{t('forgotPasswordHint')}</p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
            {error}
          </div>
        )}

        {infoMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-sm flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{infoMessage}</span>
          </div>
        )}

        <form onSubmit={handleForgotSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('email')}</label>
            <Input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" variant="primary" disabled={loading} className="w-full h-10">
            {loading ? '...' : t('forgotPasswordSubmit')}
          </Button>
          <Button variant="outline" onClick={goBackToLogin} className="w-full">
            {t('backToLogin')}
          </Button>
        </form>
      </Card>
    );
  }

  return (
    <Card className="max-w-md mx-auto mt-10 p-6 space-y-5 shadow-sm">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
          <CheckSquare className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {needsSetup ? t('setupTitle') : t('loginTitle')}
          </h1>
          {needsSetup && <p className="text-xs text-slate-500 dark:text-slate-400">{t('setupSubtitle')}</p>}
        </div>
      </div>

      {!needsSetup && providers?.ldap.enabled && (
        <div className="grid grid-cols-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setAuthModeTab('local');
              setError(null);
            }}
            className={`py-1.5 rounded-md cursor-pointer transition-colors ${
              authModeTab === 'local'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t('authTabLocal')}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthModeTab('ldap');
              setError(null);
            }}
            className={`py-1.5 rounded-md cursor-pointer transition-colors ${
              authModeTab === 'ldap'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {providers.ldap.label}
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleLoginOrSetup} className="space-y-3.5">
        {needsSetup && (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('displayName')}
            </label>
            <Input
              type="text"
              required
              placeholder={t('placeholderDisplayName')}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
        )}
        {!needsSetup && authModeTab === 'ldap' ? (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {t('ldapUsername')}
            </label>
            <Input
              type="text"
              required
              value={ldapUsername}
              onChange={(e) => setLdapUsername(e.target.value)}
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('email')}</label>
            <Input
              type="email"
              required
              placeholder={t('placeholderEmail')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {needsSetup && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('hintEmailFormat')}</p>
            )}
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">{t('password')}</label>
          <Input
            type="password"
            required
            minLength={needsSetup ? 8 : 1}
            placeholder={needsSetup ? t('placeholderPasswordMin8') : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {needsSetup && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('hintPasswordFormat')}</p>
          )}
        </div>
        <Button type="submit" variant="primary" disabled={loading} className="w-full h-10">
          {loading ? '...' : needsSetup ? t('createAdmin') : t('signIn')}
        </Button>
        {!needsSetup && authModeTab === 'local' && (
          <div className="text-right">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setInfoMessage(null);
                setView('forgot');
              }}
              className="text-xs text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 underline cursor-pointer"
            >
              {t('forgotPasswordLink')}
            </button>
          </div>
        )}
      </form>

      {!needsSetup && providers?.oidc.enabled && (
        <div className="space-y-3 pt-1">
          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
            <span className="shrink mx-3 text-xs text-slate-400 dark:text-slate-500">{t('ssoDivider')}</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
          </div>
          <a
            href="/api/v1/auth/oidc/login"
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2 transition-colors"
          >
            <KeyRound className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>
              {t('ssoSignInWith')} {providers.oidc.label}
            </span>
          </a>
        </div>
      )}
    </Card>
  );
}
