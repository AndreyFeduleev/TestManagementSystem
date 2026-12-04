import React from 'react';
import { Activity, CheckSquare, FolderKanban, FolderOpen, Globe, LogOut, Play, Settings } from 'lucide-react';
import { useI18n } from '../i18n';
import type { AuthMode, PublicUser } from '../types';

interface LayoutProps {
  user: PublicUser | null;
  authMode: AuthMode;
  currentPath: string;
  onNavigate: (path: string) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function Layout({
  user,
  authMode,
  currentPath,
  onNavigate,
  onLogout,
  children,
}: LayoutProps) {
  const { lang, toggleLang, t, tRole } = useI18n();

  const projMatch = currentPath.match(/^\/projects\/([^/]+)/);
  const activeProjectId = projMatch?.[1] ?? null;
  const isRepoTab = Boolean(activeProjectId && currentPath.includes('/repository'));
  const isRunsTab = Boolean(activeProjectId && currentPath.includes('/runs'));
  const isAutomationTab = Boolean(activeProjectId && currentPath.includes('/automation'));
  const isProjects = currentPath === '/' || currentPath.startsWith('/projects') || currentPath.startsWith('/runs');
  const isSettings = currentPath.startsWith('/settings');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 md:h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 md:gap-5">
            <button
              type="button"
              onClick={() => onNavigate('/projects')}
              className="flex items-center gap-2 font-semibold text-slate-900 hover:text-indigo-600 transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <CheckSquare className="w-4 h-4" />
              </span>
              <span className="text-base tracking-tight">{t('brand')}</span>
            </button>

            {user && (
              <nav className="hidden md:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onNavigate('/projects')}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isProjects
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <FolderKanban className="w-4 h-4 shrink-0" />
                  <span>{t('projects')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings')}
                  className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isSettings
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>{t('settings')}</span>
                </button>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              title="RU / EN"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Globe className="w-4 h-4 text-slate-500 shrink-0" />
              <span>{lang.toUpperCase()}</span>
            </button>

            {user && (
              <div className="flex items-center gap-2 md:pl-2 md:border-l md:border-slate-200">
                <div className="hidden lg:flex flex-col items-end leading-tight">
                  <span className="text-xs font-medium text-slate-800">{user.displayName}</span>
                  <span className="text-[11px] text-slate-500">
                    {tRole(user.role)}
                  </span>
                </div>
                {authMode === 'multi-user' && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title={t('logout')}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-3 sm:py-6 pb-20 md:pb-6">
        {children}
      </main>

      {user && (
        <nav
          aria-label="Mobile navigation"
          className={`md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 h-14 grid ${
            activeProjectId ? 'grid-cols-5' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate('/projects')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              isProjects && !isRepoTab && !isRunsTab && !isAutomationTab
                ? 'text-indigo-600'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <FolderKanban className="w-5 h-5" />
            <span>{t('projects')}</span>
          </button>

          {activeProjectId && (
            <>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/repository`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRepoTab ? 'text-indigo-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FolderOpen className="w-5 h-5" />
                <span>{t('repository')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/runs`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRunsTab ? 'text-indigo-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Play className="w-5 h-5" />
                <span>{t('testRuns')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/automation`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isAutomationTab ? 'text-indigo-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Activity className="w-5 h-5" />
                <span>{t('navAutomationShort')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onNavigate('/settings')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              isSettings ? 'text-indigo-600' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span>{t('settings')}</span>
          </button>
        </nav>
      )}
    </div>
  );
}
