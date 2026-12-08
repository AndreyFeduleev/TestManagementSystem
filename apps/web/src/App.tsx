import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { Layout } from './components/Layout';
import { I18nProvider, useI18n } from './i18n';
import { ThemeProvider } from './theme';
import type { AuthMode, PublicUser } from './types';

const AuthPage = lazy(() => import('./pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const AutomationPage = lazy(() =>
  import('./pages/AutomationPage').then((m) => ({ default: m.AutomationPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const ProjectsPage = lazy(() =>
  import('./pages/ProjectsPage').then((m) => ({ default: m.ProjectsPage })),
);
const AllRunsPage = lazy(() =>
  import('./pages/AllRunsPage').then((m) => ({ default: m.AllRunsPage })),
);
const RepositoryPage = lazy(() =>
  import('./pages/RepositoryPage').then((m) => ({ default: m.RepositoryPage })),
);
const RunnerPage = lazy(() =>
  import('./pages/RunnerPage').then((m) => ({ default: m.RunnerPage })),
);
const RunsPage = lazy(() => import('./pages/RunsPage').then((m) => ({ default: m.RunsPage })));
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

function AppInner() {
  const { t } = useI18n();
  const [path, setPath] = useState(
    () => (window.location.pathname || '/projects') + window.location.search,
  );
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
    const onPopState = () =>
      setPath((window.location.pathname || '/projects') + window.location.search);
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
      return <div className="text-sm text-slate-500 dark:text-slate-400 p-6">{t('loading')}</div>;
    }

    const pathname = path.split('?')[0] || '/projects';

    if (!user) {
      const initialView =
        pathname === '/activate' ? 'activate' : pathname === '/reset-password' ? 'reset' : 'login';
      return (
        <AuthPage
          needsSetup={needsSetup}
          initialView={initialView}
          onBackToLogin={() => navigate('/projects')}
          onAuthenticated={(u) => {
            setUser(u);
            setNeedsSetup(false);
            if (pathname === '/activate' || pathname === '/reset-password') {
              navigate('/projects');
            }
          }}
        />
      );
    }

    const dashMatch = pathname.match(/^\/projects\/([^/]+)\/dashboard$/);
    if (dashMatch) {
      return <DashboardPage projectId={dashMatch[1]!} user={user} onNavigate={navigate} />;
    }

    const repoMatch = pathname.match(/^\/projects\/([^/]+)\/repository$/);
    if (repoMatch) {
      const searchPart = path.includes('?') ? path.slice(path.indexOf('?') + 1) : '';
      const initialItemId = new URLSearchParams(searchPart).get('item');
      return (
        <RepositoryPage
          projectId={repoMatch[1]!}
          user={user}
          initialItemId={initialItemId}
          onNavigate={navigate}
        />
      );
    }

    const runsMatch = pathname.match(/^\/projects\/([^/]+)\/runs$/);
    if (runsMatch) {
      return <RunsPage projectId={runsMatch[1]!} user={user} onNavigate={navigate} />;
    }

    const automationMatch = pathname.match(/^\/projects\/([^/]+)\/automation$/);
    if (automationMatch) {
      return <AutomationPage projectId={automationMatch[1]!} user={user} onNavigate={navigate} />;
    }

    if (pathname === '/runs') {
      return <AllRunsPage user={user} onNavigate={navigate} />;
    }

    if (pathname === '/dashboard') {
      return <DashboardPage user={user} onNavigate={navigate} />;
    }

    const runnerMatch = pathname.match(/^\/runs\/([^/]+)$/);
    if (runnerMatch) {
      return <RunnerPage runId={runnerMatch[1]!} user={user} onNavigate={navigate} />;
    }

    if (pathname.startsWith('/settings')) {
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
      <Suspense
        fallback={
          <div className="text-sm text-slate-500 dark:text-slate-400 p-6">{t('loading')}</div>
        }
      >
        {renderContent()}
      </Suspense>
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
