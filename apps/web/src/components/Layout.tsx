import React, { useEffect, useState } from 'react';
import { Activity, BarChart3, Check, CheckSquare, FolderKanban, FolderOpen, Globe, LogOut, Monitor, Moon, Play, Search, Settings, Sun } from 'lucide-react';
import { useI18n } from '../i18n';
import { useTheme, type ThemePalette, type ThemePreference } from '../theme';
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
  const { theme, resolvedTheme, palette, setTheme, setPalette } = useTheme();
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
  const isDashboard = currentPath === '/dashboard' || currentPath.endsWith('/dashboard');
  const isRunsGlobal = currentPath === '/runs' || currentPath.startsWith('/runs/');
  const isProjects = (currentPath === '/' || currentPath.startsWith('/projects')) && !isDashboard;
  const isSettings = currentPath.startsWith('/settings');

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 uikit-glass-header">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 md:h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 lg:gap-5 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('/projects')}
              className="flex items-center gap-2 font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] transition-colors cursor-pointer"
            >
              <span className="w-8 h-8 rounded-[10px] bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
                <CheckSquare className="w-4 h-4" />
              </span>
              <span className="text-base tracking-tight">{t('brand')}</span>
            </button>

            {user && (
              <nav className="hidden md:flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onNavigate('/projects')}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer ${
                    isProjects
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <FolderKanban className="w-4 h-4 shrink-0" />
                  <span>{t('projects')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/runs')}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer ${
                    isRunsGlobal
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>{t('testRuns')}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(activeProjectId ? `/projects/${activeProjectId}/dashboard` : '/dashboard')
                  }
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer ${
                    isDashboard
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  <span>{t('navDashboard')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/settings')}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[13px] font-medium transition-colors cursor-pointer ${
                    isSettings
                      ? 'bg-[var(--accent-tint)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--text-primary)]'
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
                className="inline-flex items-center justify-center sm:justify-between md:justify-center lg:justify-between gap-2 h-8 px-2.5 sm:px-3 sm:w-44 md:w-8 md:px-0 lg:w-60 lg:px-3 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.06] text-xs text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.10] cursor-pointer transition-colors"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Search className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline md:hidden lg:inline truncate">{t('cmdPaletteTrigger')}</span>
                </span>
                <kbd className="hidden sm:inline-block md:hidden lg:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-white/80 dark:bg-[#2C2C2E] border border-black/[0.08] dark:border-white/[0.10] text-[#6E6E73] dark:text-[#98989D] shrink-0">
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
                  className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.06] text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.10] cursor-pointer transition-colors"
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
                      {theme === opt.id && <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />}
                    </DropdownMenuItem>
                  );
                })}
                <div className="my-1 border-t border-black/[0.08] dark:border-white/[0.10]" />
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
                  {t('paletteLabel')}
                </div>
                {(
                  [
                    { id: 'blue', label: t('paletteBlue'), swatch: '#3b6fc2' },
                    { id: 'slate', label: t('paletteSlate'), swatch: '#3f6ba8' },
                    { id: 'lavender', label: t('paletteLavender'), swatch: '#6c50a8' },
                    { id: 'aqua', label: t('paletteAqua'), swatch: '#217870' },
                  ] as { id: ThemePalette; label: string; swatch: string }[]
                ).map((opt) => (
                  <DropdownMenuItem
                    key={opt.id}
                    onSelect={() => setPalette(opt.id)}
                    className="justify-between"
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: opt.swatch }}
                      />
                      <span>{opt.label}</span>
                    </span>
                    {palette === opt.id && <Check className="w-3.5 h-3.5 text-[var(--accent-text)]" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              onClick={toggleLang}
              title="RU / EN"
              className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.06] text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.10] cursor-pointer transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#98989D] shrink-0" />
              <span>{lang.toUpperCase()}</span>
            </button>

            {user && (
              <div className="flex items-center gap-2 md:pl-2 md:border-l md:border-black/[0.08] dark:md:border-white/[0.10]">
                <div className="hidden lg:flex flex-col items-end leading-tight">
                  <span className="text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">{user.displayName}</span>
                  <span className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                    {tRole(user.role)}
                  </span>
                </div>
                {authMode === 'multi-user' && (
                  <button
                    type="button"
                    onClick={onLogout}
                    title={t('logout')}
                    className="inline-flex items-center justify-center w-8 h-8 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-black/[0.03] dark:bg-white/[0.06] text-[var(--text-secondary)] hover:text-[var(--semantic-red)] hover:bg-rose-500/10 cursor-pointer transition-colors"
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
          className={`md:hidden fixed bottom-0 inset-x-0 z-30 uikit-glass-header !border-b-0 !border-t border-white/60 dark:border-white/15 h-14 grid ${
            activeProjectId ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          <button
            type="button"
            onClick={() => onNavigate('/projects')}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
              isProjects && !isRepoTab && !isRunsTab && !isAutomationTab
                ? 'text-[var(--accent-text)]'
                : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
            }`}
          >
            <FolderKanban className="w-5 h-5" />
            <span>{t('projects')}</span>
          </button>

          {!activeProjectId && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('/runs')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRunsGlobal
                    ? 'text-[var(--accent-text)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Play className="w-5 h-5" />
                <span>{t('testRuns')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isDashboard
                    ? 'text-[var(--accent-text)]'
                    : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <BarChart3 className="w-5 h-5" />
                <span>{t('navDashboard')}</span>
              </button>
            </>
          )}

          {activeProjectId && (
            <>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/repository`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRepoTab ? 'text-[var(--accent-text)]' : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <FolderOpen className="w-5 h-5" />
                <span>{t('repository')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/runs`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isRunsTab ? 'text-[var(--accent-text)]' : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                <Play className="w-5 h-5" />
                <span>{t('testRuns')}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate(`/projects/${activeProjectId}/automation`)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  isAutomationTab ? 'text-[var(--accent-text)]' : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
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
              isSettings ? 'text-[var(--accent-text)]' : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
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
