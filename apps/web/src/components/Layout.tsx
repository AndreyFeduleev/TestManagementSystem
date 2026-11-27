import React from 'react';
import { CheckSquare, FolderKanban, Globe, LogOut, Settings } from 'lucide-react';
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

  const isProjects = currentPath === '/' || currentPath.startsWith('/projects') || currentPath.startsWith('/runs');
  const isSettings = currentPath.startsWith('/settings');

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 sm:gap-6">
            <button
              type="button"
              onClick={() => onNavigate('/projects')}
              className="flex items-center gap-2 font-semibold text-slate-900 hover:text-indigo-600 transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                <CheckSquare className="w-4 h-4" />
              </span>
              <span className="text-base tracking-tight">{t('brand')}</span>
            </button>

            {user && (
              <nav className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/projects')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                    isProjects
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <FolderKanban className="w-4 h-4" />
                  <span>{t('projects')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings')}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-sm font-medium transition-colors cursor-pointer ${
                    isSettings
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Settings className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('settings')}</span>
                </button>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              title="RU / EN"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-slate-500" />
              <span>{lang.toUpperCase()}</span>
            </button>

            {user && (
              <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
                <div className="hidden md:flex flex-col items-end leading-tight">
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
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {children}
      </main>
    </div>
  );
}
