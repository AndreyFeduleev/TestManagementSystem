import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, FileText, FolderKanban, Play, Search, X } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { GlobalSearchResponse } from '../types';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

interface FlatResult {
  id: string;
  group: 'projects' | 'items' | 'runs' | 'plans';
  title: string;
  subtitle?: string;
  badge?: string;
  path: string;
}

export function CommandPalette({ open, onClose, onNavigate }: CommandPaletteProps) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    setTimeout(() => inputRef.current?.focus(), 20);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .globalSearch(query, 8)
        .then((res) => {
          if (active) {
            setData(res);
            setActiveIndex(0);
          }
        })
        .catch(() => {
          if (active) setData({ query, projects: [], items: [], runs: [], plans: [] });
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, query ? 150 : 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  const flatResults = useMemo<FlatResult[]>(() => {
    if (!data) return [];
    const list: FlatResult[] = [];
    for (const p of data.projects) {
      list.push({
        id: `proj:${p.id}`,
        group: 'projects',
        title: p.name,
        badge: p.key,
        path: `/projects/${p.id}/repository`,
      });
    }
    for (const it of data.items) {
      list.push({
        id: `item:${it.id}`,
        group: 'items',
        title: it.title,
        badge: it.code,
        subtitle: it.projectKey,
        path: `/projects/${it.projectId}/repository?item=${it.id}`,
      });
    }
    for (const r of data.runs) {
      list.push({
        id: `run:${r.id}`,
        group: 'runs',
        title: r.title,
        badge: r.projectKey,
        subtitle: r.environment ?? r.status,
        path: `/runs/${r.id}`,
      });
    }
    for (const pl of data.plans) {
      list.push({
        id: `plan:${pl.id}`,
        group: 'plans',
        title: pl.title,
        badge: pl.projectKey,
        subtitle: pl.status,
        path: `/projects/${pl.projectId}/runs`,
      });
    }
    return list;
  }, [data]);

  const selectResult = (res: FlatResult) => {
    onClose();
    onNavigate(res.path);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (flatResults.length ? (prev + 1) % flatResults.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          flatResults.length ? (prev - 1 + flatResults.length) % flatResults.length : 0,
        );
      } else if (e.key === 'Enter' && flatResults[activeIndex]) {
        e.preventDefault();
        selectResult(flatResults[activeIndex]!);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, flatResults, activeIndex]);

  if (!open) return null;

  const groupLabel = (group: FlatResult['group']) => {
    switch (group) {
      case 'projects':
        return t('cmdPaletteGroupProjects');
      case 'items':
        return t('cmdPaletteGroupItems');
      case 'runs':
        return t('cmdPaletteGroupRuns');
      case 'plans':
        return t('cmdPaletteGroupPlans');
    }
  };

  const groupIcon = (group: FlatResult['group']) => {
    switch (group) {
      case 'projects':
        return <FolderKanban className="w-4 h-4 text-indigo-500 shrink-0" />;
      case 'items':
        return <FileText className="w-4 h-4 text-emerald-500 shrink-0" />;
      case 'runs':
        return <Play className="w-4 h-4 text-amber-500 shrink-0" />;
      case 'plans':
        return <CalendarRange className="w-4 h-4 text-sky-500 shrink-0" />;
    }
  };

  const groups: FlatResult['group'][] = ['projects', 'items', 'runs', 'plans'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-3 bg-slate-900/50 dark:bg-black/70 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center gap-2.5 px-3.5 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('cmdPalettePlaceholder')}
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-2">
          {loading && flatResults.length === 0 && (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('loading')}
            </div>
          )}

          {!loading && flatResults.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('cmdPaletteEmpty')}
            </div>
          )}

          {groups.map((grp) => {
            const entries = flatResults.filter((r) => r.group === grp);
            if (entries.length === 0) return null;
            return (
              <div key={grp} className="space-y-0.5">
                <div className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {groupLabel(grp)}
                </div>
                {entries.map((entry) => {
                  const idx = flatResults.indexOf(entry);
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectResult(entry)}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-sm transition-colors cursor-pointer ${
                        active
                          ? 'bg-indigo-50 text-indigo-900 dark:bg-indigo-500/20 dark:text-indigo-100'
                          : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {groupIcon(entry.group)}
                        {entry.badge && (
                          <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                            {entry.badge}
                          </span>
                        )}
                        <span className="truncate font-medium">{entry.title}</span>
                      </span>
                      {entry.subtitle && (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                          {entry.subtitle}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-[11px] text-slate-500 dark:text-slate-400">
          {t('cmdPaletteHint')}
        </div>
      </div>
    </div>
  );
}
