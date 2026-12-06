import React, { useEffect, useState } from 'react';
import { Activity, Check, CheckSquare, FolderKanban, FolderOpen, Globe, LogOut, Monitor, Moon, Play, Search, Settings, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme, type ThemePreference } from '../theme';
import type { AuthMode, PublicUser } from '../types';
import { CommandPalette } from './CommandPalette';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './ui/DropdownMenu';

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
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [cmdOpen, setCmdOpen] = useState(false);

  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  const projMatch = currentPath.match(/^\/projects\/([^/]+)/);
  const activeProjectId = projMatch?.[1] ?? null;
  const isRepoTab = Boolean(activeProjectId && currentPath.includes('/repository'));
  const isRunsTab = Boolean(activeProjectId && currentPath.includes('/runs'));
  const isAutomationTab = Boolean(activeProjectId && currentPath.includes('/automation'));
  const isProjects = currentPath === '/' || currentPath.startsWith('/projects') || currentPath.startsWith('/runs');
  const isSettings = currentPath.startsWith('/settings');

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 md:h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 md:gap-5">
            <button
              type="button"
              onClick={() => onNavigate('/projects')}
              className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors cursor-pointer"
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
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Settings className="w-4 h-4 shrink-0" />
                  <span>{t('settings')}</span>
                </button>
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2">
            {user && (
              <button
                type="button"
                onClick={() => setCmdOpen(true)}
                aria-label={t('cmdPaletteTrigger')}
                title="Cmd+K / Ctrl+K"
                className="inline-flex items-center justify-center sm:justify-between gap-2 h-9 px-2.5 sm:px-3 sm:w-52 md:w-64 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Search className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline truncate">{t('cmdPaletteTrigger')}</span>
                </span>
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 shrink-0">
                  ⌘K
                </kbd>
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={t('themeLabel')}
                  title={t('themeLabel')}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {resolvedTheme === 'dark' ? (
                    <Moon className="w-4 h-4" />
                  ) : (
                    <Sun className="w-4 h-4" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(
                  [
                    { id: 'light', label: t('themeLight'), icon: Sun },
                    { id: 'dark', label: t('themeDark'), icon: Moon },
                    { id: 'system', label: t('themeSystem'), icon: Monitor },
                  ] as { id: ThemePreference; label: string; icon: typeof Sun }[]
                ).map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <DropdownMenuItem
                      key={opt.id}
                      onSelect={() => setTheme(opt.id)}
                      className="justify-between"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </span>
                      {theme === opt.id && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              onClick={toggleLang}
              title="RU / EN"
              className="inline-flex items-center justify-center gap-1.5 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>{lang.toUpperCase()}</span>
            </button>

            {user && (
              <div className="flex items-center gap-2 md:pl-2 md:border-l md:border-slate-200 dark:md:border-slate-800">
                <div className="hidden lg:flex flex-col items-end leading-tight">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-100">{user.displayName}</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {tRole(user.role)}
                  </span>
                </div>
                {authMode === 'multi-user' && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title={t('logout')}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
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
          className={`md:hidden fixed bottom-0 inset-x-0 z-30 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 h-14 grid ${
            activeProjectId ? 'grid-cols-5' : 'grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate('/projects')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              isProjects && !isRepoTab && !isRunsTab && !isAutomationTab
                ? 'text-indigo-600 dark:text-indigo-400'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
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
                  isRepoTab ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <FolderOpen className="w-5 h-5" />
                <span>{t('repository')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/runs`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRunsTab ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Play className="w-5 h-5" />
                <span>{t('testRuns')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/automation`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isAutomationTab ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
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
              isSettings ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span>{t('settings')}</span>
          </button>
        </nav>
      )}
      {user && (
        <CommandPalette
          open={cmdOpen}
          onClose={() => setCmdOpen(false)}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
