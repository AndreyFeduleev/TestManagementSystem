import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { Layout } from './components/Layout';
import { I18nProvider, useI18n } from './i18n';
import { ThemeProvider } from './theme';
import { AuthPage } from './pages/AuthPage';
import { AutomationPage } from './pages/AutomationPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { RepositoryPage } from './pages/RepositoryPage';
import { RunnerPage } from './pages/RunnerPage';
import { RunsPage } from './pages/RunsPage';
import { SettingsPage } from './pages/SettingsPage';
import type { AuthMode, PublicUser } from './types';

function AppInner() {
  const { t } = useI18n();
  const [path, setPath] = useState(() => window.location.pathname || '/projects');
  const [authMode, setAuthMode] = useState<AuthMode>('single-user');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAuth = useCallback(async () => {
    setLoading(true);
    try {
      const me = await api.getAuthMe();
      setAuthMode(me.authMode);
      setNeedsSetup(me.needsSetup);
      setUser(me.user);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuth();
  }, [loadAuth]);

  useEffect(() => {
    const onPopState = () => setPath(window.location.pathname || '/projects');
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextPath: string) => {
    if (nextPath !== path) {
      window.history.pushState(null, '', nextPath);
      setPath(nextPath);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    navigate('/projects');
  };

  const renderContent = () => {
    if (loading) {
      return <div className="text-sm text-slate-500 p-6">{t('loading')}</div>;
    }

    if (!user) {
      const initialView =
        path === '/activate' ? 'activate' : path === '/reset-password' ? 'reset' : 'login';
      return (
        <AuthPage
          needsSetup={needsSetup}
          initialView={initialView}
          onBackToLogin={() => navigate('/projects')}
          onAuthenticated={(u) => {
            setUser(u);
            setNeedsSetup(false);
            if (path === '/activate' || path === '/reset-password') {
              navigate('/projects');
            }
          }}
        />
      );
    }

    const repoMatch = path.match(/^\/projects\/([^/]+)\/repository$/);
    if (repoMatch) {
      return <RepositoryPage projectId={repoMatch[1]!} user={user} onNavigate={navigate} />;
    }

    const runsMatch = path.match(/^\/projects\/([^/]+)\/runs$/);
    if (runsMatch) {
      return <RunsPage projectId={runsMatch[1]!} user={user} onNavigate={navigate} />;
    }

    const automationMatch = path.match(/^\/projects\/([^/]+)\/automation$/);
    if (automationMatch) {
      return <AutomationPage projectId={automationMatch[1]!} user={user} onNavigate={navigate} />;
    }

    const runnerMatch = path.match(/^\/runs\/([^/]+)$/);
    if (runnerMatch) {
      return <RunnerPage runId={runnerMatch[1]!} user={user} onNavigate={navigate} />;
    }

    if (path.startsWith('/settings')) {
      return <SettingsPage user={user} onNavigate={navigate} />;
    }

    return <ProjectsPage user={user} onNavigate={navigate} />;
  };

  return (
    <Layout
      user={user}
      authMode={authMode}
      currentPath={path}
      onNavigate={navigate}
      onLogout={handleLogout}
    >
      {renderContent()}
    </Layout>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AppInner />
      </I18nProvider>
    </ThemeProvider>
  );
}
