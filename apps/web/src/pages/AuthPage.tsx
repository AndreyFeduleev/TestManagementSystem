import React, { useState } from 'react';
import { CheckSquare } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { PublicUser } from '../types';

interface AuthPageProps {
  needsSetup: boolean;
  onAuthenticated: (user: PublicUser) => void;
}

export function AuthPage({ needsSetup, onAuthenticated }: AuthPageProps) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = needsSetup
        ? await api.setupAdmin({ email, password, displayName })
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
    </div>
  );
}
