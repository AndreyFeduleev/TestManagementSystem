import React, { useEffect, useState } from 'react';
import { CheckSquare, KeyRound } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { AuthProvidersResponse, PublicUser } from '../types';

interface AuthPageProps {
  needsSetup: boolean;
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthPage({ needsSetup, onAuthenticated }: AuthPageProps) {
  const { t } = useI18n();
  const [authModeTab, setAuthModeTab] = useState<'local' | 'ldap'>('local');
  const [providers, setProviders] = useState<AuthProvidersResponse | null>(null);
  const [email, setEmail] = useState('');
  const [ldapUsername, setLdapUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (needsSetup) return;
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
  }, [needsSetup, t]);

  const handleSubmit = async (e: React.FormEvent) => {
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
      setError(err instanceof Error ? err.message : 'Auth failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto mt-10 bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
          <CheckSquare className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            {needsSetup ? t('setupTitle') : t('loginTitle')}
          </h1>
          {needsSetup && <p className="text-xs text-slate-500">{t('setupSubtitle')}</p>}
        </div>
      </div>

      {!needsSetup && providers?.ldap.enabled && (
        <div className="grid grid-cols-2 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setAuthModeTab('local');
              setError(null);
            }}
            className={`py-1.5 rounded-md cursor-pointer ${
              authModeTab === 'local'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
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
            className={`py-1.5 rounded-md cursor-pointer ${
              authModeTab === 'ldap'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {providers.ldap.label}
          </button>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {needsSetup && (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('displayName')}
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        )}
        {!needsSetup && authModeTab === 'ldap' ? (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('ldapUsername')}
            </label>
            <input
              type="text"
              required
              value={ldapUsername}
              onChange={(e) => setLdapUsername(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">{t('email')}</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">{t('password')}</label>
          <input
            type="password"
            required
            minLength={needsSetup ? 8 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
        >
          {loading ? '...' : needsSetup ? t('createAdmin') : t('signIn')}
        </button>
      </form>

      {!needsSetup && providers?.oidc.enabled && (
        <div className="space-y-3 pt-1">
          <div className="relative flex items-center">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-xs text-slate-400">{t('ssoDivider')}</span>
            <div className="flex-grow border-t border-slate-200" />
          </div>
          <a
            href="/api/v1/auth/oidc/login"
            className="w-full py-2.5 px-4 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-medium hover:bg-slate-50 flex items-center justify-center gap-2"
          >
            <KeyRound className="w-4 h-4 text-indigo-600" />
            <span>
              {t('ssoSignInWith')} {providers.oidc.label}
            </span>
          </a>
        </div>
      )}
    </div>
  );
}
