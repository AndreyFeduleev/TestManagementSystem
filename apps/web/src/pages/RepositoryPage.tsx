import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit2,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Inbox,
  Layers,
  Menu,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { CsvImportModal } from '../components/CsvImportModal';
import { ItemEditorModal } from '../components/ItemEditorModal';
import { PromptModal } from '../components/PromptModal';
import { useI18n } from '../i18n';
import {
  can,
  type Priority,
  type Project,
  type PublicUser,
  type Suite,
  type TestItemDetail,
  type TestItemKind,
  type TestItemSummary,
} from '../types';

interface RepositoryPageProps {
  projectId: string;
  user: PublicUser;
  onNavigate: (path: string) => void;
}

const PRIORITY_BADGE: Record<Priority, string> = {
  critical: 'bg-rose-100 text-rose-800',
  high: 'bg-amber-100 text-amber-800',
  medium: 'bg-sky-100 text-sky-800',
  low: 'bg-slate-100 text-slate-700',
};

export function RepositoryPage({ projectId, user, onNavigate }: RepositoryPageProps) {
  const { t, tPriority } = useI18n();
  const [project, setProject] = useState<Project | null>(null);
  const [suites, setSuites] = useState<Suite[]>([]);
  const [items, setItems] = useState<TestItemSummary[]>([]);
  const [tags, setTags] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedSuite, setSelectedSuite] = useState<string>('all'); // 'all' | 'root' | suiteId
  const [trashMode, setTrashMode] = useState(false);
  const [kindFilter, setKindFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [searchQ, setSearchQ] = useState('');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [expandedSuites, setExpandedSuites] = useState<Set<string>>(new Set());

  const [editorState, setEditorState] = useState<{
    open: boolean;
    kind: TestItemKind;
    editing: TestItemDetail | null;
  }>({ open: false, kind: 'case', editing: null });
  const [csvOpen, setCsvOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    run: () => Promise<void>;
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [promptState, setPromptState] = useState<{
    title: string;
    description?: string;
    label: string;
    placeholder?: string;
    initialValue?: string;
    confirmLabel: string;
    onSubmit: (val: string) => Promise<void>;
  } | null>(null);
  const [promptLoading, setPromptLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [draggingIds, setDraggingIds] = useState<string[]>([]);
  const [dropTargetSuite, setDropTargetSuite] = useState<string | null>(null);

  const canWrite = can(user.role, 'items.write');
  const canPurge = can(user.role, 'items.purge');
  const canRun = can(user.role, 'runs.write');

  useEffect(() => {
    setSelectedIds([]);
  }, [projectId, selectedSuite, trashMode]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [projRes, suiteRes, tagRes, itemsRes] = await Promise.all([
        api.getProject(projectId),
        api.listSuites(projectId),
        api.listTags(projectId),
        api.listItems(projectId, {
          suiteId: trashMode || selectedSuite === 'all' ? undefined : selectedSuite,
          kind: kindFilter || undefined,
          priority: priorityFilter || undefined,
          tag: tagFilter || undefined,
          q: searchQ || undefined,
          deleted: trashMode,
        }),
      ]);
      setProject(projRes.project);
      setSuites(suiteRes.suites);
      setTags(tagRes.tags);
      setItems(itemsRes.items);
    } finally {
      setLoading(false);
    }
  }, [projectId, selectedSuite, trashMode, kindFilter, priorityFilter, tagFilter, searchQ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAll = () => {
    if (items.length === 0) return;
    const visibleIds = items.map((i) => i.id);
    const allSelected = visibleIds.every((id) => selectedIds.includes(id));
    setSelectedIds(allSelected ? [] : visibleIds);
  };

  const handleBulkMove = async (targetSuiteId: string | null, idsOverride?: string[]) => {
    const targetIds = idsOverride ?? selectedIds;
    if (targetIds.length === 0) return;
    setActionError(null);
    setBulkBusy(true);
    try {
      await api.bulkItemsAction(projectId, {
        itemIds: targetIds,
        action: 'move',
        suiteId: targetSuiteId,
      });
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkPriority = async (priority: Priority) => {
    if (selectedIds.length === 0) return;
    setActionError(null);
    setBulkBusy(true);
    try {
      await api.bulkItemsAction(projectId, {
        itemIds: selectedIds,
        action: 'set_priority',
        priority,
      });
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBulkBusy(false);
    }
  };

  const openBulkTagsPrompt = () => {
    if (selectedIds.length === 0) return;
    setPromptState({
      title: t('bulkAddTagsTitle'),
      label: t('bulkAddTags'),
      placeholder: t('bulkAddTagsPlaceholder'),
      initialValue: '',
      confirmLabel: t('save'),
      onSubmit: async (val) => {
        const parsedTags = val
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (parsedTags.length === 0) return;
        await api.bulkItemsAction(projectId, {
          itemIds: selectedIds,
          action: 'add_tags',
          tags: parsedTags,
        });
        setSelectedIds([]);
        await loadData();
      },
    });
  };

  const openBulkRunPrompt = () => {
    if (selectedIds.length === 0) return;
    setPromptState({
      title: t('startRun'),
      description: `${t('bulkSelectedCount')}: ${selectedIds.length}`,
      label: t('startRunLabel'),
      initialValue: `${project?.key ?? 'RUN'} Selected (${selectedIds.length})`,
      confirmLabel: t('create'),
      onSubmit: async (title) => {
        const created = await api.createRun(projectId, {
          title,
          itemIds: selectedIds,
        });
        setSelectedIds([]);
        onNavigate(`/runs/${created.run.id}`);
      },
    });
  };

  const handleBulkTrash = async () => {
    if (selectedIds.length === 0) return;
    setActionError(null);
    setBulkBusy(true);
    try {
      await api.bulkItemsAction(projectId, {
        itemIds: selectedIds,
        action: 'trash',
      });
      setSelectedIds([]);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    } finally {
      setBulkBusy(false);
    }
  };

  const openCreateSuitePrompt = (parentId: string | null) => {
    setPromptState({
      title: t('newSuite'),
      description: t('newSuiteDesc'),
      label: t('newSuiteLabel'),
      initialValue: '',
      confirmLabel: t('create'),
      onSubmit: async (title) => {
        await api.createSuite(projectId, { parentId, title });
        if (parentId) {
          setExpandedSuites((prev) => new Set(prev).add(parentId));
        }
        await loadData();
      },
    });
  };

  const openRenameSuitePrompt = (suite: Suite) => {
    setPromptState({
      title: t('renameSuite'),
      label: t('newSuiteLabel'),
      initialValue: suite.title,
      confirmLabel: t('save'),
      onSubmit: async (title) => {
        await api.updateSuite(suite.id, { title });
        await loadData();
      },
    });
  };

  const handleCopySuite = async (suiteId: string) => {
    setActionError(null);
    try {
      await api.copySuite(suiteId);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleDeleteSuite = async (suiteId: string) => {
    await api.deleteSuite(suiteId);
    if (selectedSuite === suiteId) setSelectedSuite('all');
    await loadData();
  };

  const handleOpenEdit = async (itemId: string) => {
    setActionError(null);
    try {
      const res = await api.getItem(itemId);
      setEditorState({ open: true, kind: res.item.kind, editing: res.item });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleCopyItem = async (itemId: string) => {
    setActionError(null);
    try {
      await api.copyItem(itemId);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleTrashItem = async (itemId: string) => {
    await api.trashItem(itemId);
    await loadData();
  };

  const handleRestoreItem = async (itemId: string) => {
    setActionError(null);
    try {
      await api.restoreItem(itemId);
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handlePurgeItem = async (itemId: string) => {
    await api.purgeItem(itemId);
    await loadData();
  };

  const openQuickRunPrompt = () => {
    setPromptState({
      title: t('startRun'),
      description: t('startRunDesc'),
      label: t('startRunLabel'),
      placeholder: t('runTitlePlaceholder'),
      initialValue: `${project?.key ?? 'TMS'} Run`,
      confirmLabel: t('create'),
      onSubmit: async (title) => {
        const res = await api.createRun(projectId, {
          title,
          ...(selectedSuite !== 'all' && selectedSuite !== 'root'
            ? { suiteIds: [selectedSuite] }
            : { includeAllActive: true }),
        });
        onNavigate(`/runs/${res.run.id}`);
      },
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedSuites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hasActiveFilters = Boolean(kindFilter || priorityFilter || tagFilter || searchQ.trim());

  const renderSuiteTree = (parentId: string | null = null, depth = 0): React.ReactNode => {
    const children = suites.filter((s) => s.parentId === parentId);
    if (children.length === 0) return null;

    return children.map((s) => {
      const hasChildren = suites.some((c) => c.parentId === s.id);
      const isExpanded = expandedSuites.has(s.id);
      const isSelected = !trashMode && selectedSuite === s.id;

      return (
        <div key={s.id}>
          <div
            className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md text-sm cursor-pointer transition-colors ${
              dropTargetSuite === s.id
                ? 'ring-2 ring-indigo-400 bg-indigo-50 text-indigo-800 font-medium'
                : isSelected
                  ? 'bg-indigo-50 text-indigo-700 font-medium'
                  : 'text-slate-700 hover:bg-slate-100'
            }`}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            onDragOver={(e) => {
              if (!canWrite || trashMode || draggingIds.length === 0) return;
              e.preventDefault();
              setDropTargetSuite(s.id);
            }}
            onDragLeave={() => {
              if (dropTargetSuite === s.id) setDropTargetSuite(null);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDropTargetSuite(null);
              if (!canWrite || trashMode || draggingIds.length === 0) return;
              const ids = [...draggingIds];
              setDraggingIds([]);
              void handleBulkMove(s.id, ids);
            }}
            onClick={() => {
              setTrashMode(false);
              setSelectedSuite(s.id);
              setMobileDrawerOpen(false);
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(s.id);
                  }}
                  className="p-0.5 text-slate-400 hover:text-slate-700"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4" />
              )}
              {isSelected || isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/80" />
              )}
              <span className="truncate">{s.title}</span>
              <span className="text-[11px] text-slate-400">({s.itemCount})</span>
            </div>

            {canWrite && (
              <div
                className={`${isSelected ? 'flex' : 'hidden lg:flex lg:opacity-60 lg:group-hover:opacity-100'} items-center gap-0.5 shrink-0 transition-opacity`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  title={t('newSuite')}
                  onClick={() => openCreateSuitePrompt(s.id)}
                  className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t('copySuite')}
                  onClick={() => handleCopySuite(s.id)}
                  className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t('renameSuite')}
                  onClick={() => openRenameSuitePrompt(s)}
                  className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t('delete')}
                  onClick={() =>
                    setConfirmAction({
                      title: t('confirmDeleteTitle'),
                      message: `${s.title}: ${t('confirmDeleteSuite')}`,
                      run: () => handleDeleteSuite(s.id),
                    })
                  }
                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          {hasChildren && isExpanded && (
            <div className="ml-3 pl-1 border-l border-slate-200">
              {renderSuiteTree(s.id, depth + 1)}
            </div>
          )}
        </div>
      );
    });
  };

  const sidebarContent = (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 px-1">
          {t('sidebarFiltersHeader')}
        </div>
        <button
          type="button"
          onClick={() => {
            setTrashMode(false);
            setSelectedSuite('all');
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-md text-sm cursor-pointer ${
            !trashMode && selectedSuite === 'all'
              ? 'bg-indigo-50 text-indigo-700 font-medium'
              : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{t('allItems')}</span>
        </button>
        <button
          type="button"
          onDragOver={(e) => {
            if (!canWrite || trashMode || draggingIds.length === 0) return;
            e.preventDefault();
            setDropTargetSuite('root');
          }}
          onDragLeave={() => {
            if (dropTargetSuite === 'root') setDropTargetSuite(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDropTargetSuite(null);
            if (!canWrite || trashMode || draggingIds.length === 0) return;
            const ids = [...draggingIds];
            setDraggingIds([]);
            void handleBulkMove(null, ids);
          }}
          onClick={() => {
            setTrashMode(false);
            setSelectedSuite('root');
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-md text-sm cursor-pointer transition-colors ${
            dropTargetSuite === 'root'
              ? 'ring-2 ring-indigo-400 bg-indigo-50 text-indigo-800 font-medium'
              : !trashMode && selectedSuite === 'root'
                ? 'bg-indigo-50 text-indigo-700 font-medium'
                : 'text-slate-700 hover:bg-slate-100'
          }`}
        >
          <Inbox className="w-3.5 h-3.5 shrink-0" />
          <span>{t('rootItems')}</span>
        </button>
      </div>

      <div className="pt-3 border-t border-slate-200 space-y-1.5">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            {t('sidebarFoldersHeader')}
          </span>
          {canWrite && (
            <button
              type="button"
              onClick={() => openCreateSuitePrompt(null)}
              className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-[11px] font-medium cursor-pointer"
              title={t('newSuite')}
            >
              {t('newFolderBtn')}
            </button>
          )}
        </div>
        {suites.length === 0 ? (
          <p className="text-xs text-slate-400 px-1.5 py-1">{t('noFoldersHint')}</p>
        ) : (
          <div className="space-y-0.5">{renderSuiteTree(null, 0)}</div>
        )}
      </div>

      <div className="pt-3 border-t border-slate-200">
        <button
          type="button"
          onClick={() => {
            setTrashMode(true);
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm cursor-pointer ${
            trashMode
              ? 'bg-rose-50 text-rose-700 font-medium'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Trash2 className="w-4 h-4" />
          <span>{t('trash')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-slate-500">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-indigo-600 cursor-pointer"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <span className="font-medium text-slate-700 truncate">
          {project?.name ?? '...'}
        </span>
      </div>

      {/* Header + Sub-nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="hidden md:flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-xs font-semibold">
              {project?.key ?? '...'}
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              {project?.name ?? t('loading')}
            </h1>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/repository`)}
            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-semibold cursor-pointer"
          >
            {t('repository')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/runs`)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
          >
            {t('testRuns')}
          </button>
        </div>
      </div>

      {/* Action bar */}
      {actionError && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
          {actionError}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canWrite && (
          <>
            <button
              type="button"
              onClick={() =>
                setEditorState({ open: true, kind: 'case', editing: null })
              }
              className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 cursor-pointer whitespace-nowrap"
            >
              <span className="sm:hidden">{t('newCaseShort')}</span>
              <span className="hidden sm:inline">{t('newCase')}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setEditorState({ open: true, kind: 'checklist', editing: null })
              }
              className="px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-medium hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <span className="sm:hidden">{t('newChecklistShort')}</span>
              <span className="hidden sm:inline">{t('newChecklist')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCsvOpen(true)}
              className="hidden md:flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-medium hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t('importCsv')}</span>
            </button>
          </>
        )}
        <div className="hidden md:inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden">
          <span className="px-2.5 py-2 text-xs font-medium text-slate-500 bg-slate-50 border-r border-slate-200 inline-flex items-center gap-1">
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t('exportLabel')}</span>
          </span>
          <a
            href={api.exportCsvUrl(projectId, selectedSuite)}
            title="Export CSV"
            className="px-2.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 border-r border-slate-200"
          >
            {t('exportCsv')}
          </a>
          <a
            href={api.exportJsonUrl(projectId, selectedSuite)}
            title="Export JSON"
            className="px-2.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 border-r border-slate-200"
          >
            {t('exportJson')}
          </a>
          <a
            href={api.exportMarkdownUrl(projectId, selectedSuite)}
            title="Export Markdown"
            className="px-2.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50 border-r border-slate-200"
          >
            {t('exportMd')}
          </a>
          <a
            href={api.exportXlsxUrl(projectId, selectedSuite)}
            title="Export Excel (.xlsx)"
            className="px-2.5 py-2 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('exportXlsx')}
          </a>
        </div>
        {canRun && (
          <button
            type="button"
            onClick={openQuickRunPrompt}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 text-xs sm:text-sm font-medium hover:bg-indigo-100 cursor-pointer md:ml-auto whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span className="sm:hidden">{t('startRunShort')}</span>
            <span className="hidden sm:inline">{t('startRun')}</span>
          </button>
        )}
      </div>

      {/* 2-pane workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <aside className="hidden lg:block lg:col-span-3 bg-white rounded-xl border border-slate-200 p-3.5">
          {sidebarContent}
        </aside>

        {mobileDrawerOpen && (
          <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-72 bg-white h-full p-4 shadow-xl overflow-y-auto">
              <div className="flex justify-end mb-2">
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {sidebarContent}
            </div>
            <div
              className="flex-1 bg-slate-900/40"
              onClick={() => setMobileDrawerOpen(false)}
            />
          </div>
        )}

        <section className="lg:col-span-9 space-y-3">
          {trashMode && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-rose-900">{t('trashBannerTitle')}</div>
                <div className="text-xs text-rose-700">{t('trashBannerHint')}</div>
              </div>
              <button
                type="button"
                onClick={() => setTrashMode(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-xs font-medium hover:bg-rose-100 cursor-pointer"
              >
                {t('backToActive')}
              </button>
            </div>
          )}

          {/* Filters */}
          <div className="bg-white rounded-xl border border-slate-200 p-2.5 sm:p-3 space-y-2 sm:space-y-0 sm:grid sm:grid-cols-4 sm:gap-2">
            <div className="flex items-center gap-2 sm:col-span-2">
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={t('search')}
                className="flex-1 min-w-0 px-3 py-2 sm:py-1.5 rounded-lg border border-slate-300 text-sm"
              />
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((v) => !v)}
                className={`sm:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium shrink-0 cursor-pointer ${
                  mobileFiltersOpen || kindFilter || priorityFilter || tagFilter
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{t('filtersBtn')}</span>
              </button>
            </div>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className={`${mobileFiltersOpen ? 'block' : 'hidden'} sm:block w-full px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-300 bg-white text-sm`}
            >
              <option value="">{t('allKinds')}</option>
              <option value="case">{t('kindCase')}</option>
              <option value="checklist">{t('kindChecklist')}</option>
            </select>
            <div className={`${mobileFiltersOpen ? 'flex' : 'hidden'} sm:flex gap-2`}>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="w-full px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
              >
                <option value="">{t('allPriorities')}</option>
                <option value="critical">{tPriority('critical')}</option>
                <option value="high">{tPriority('high')}</option>
                <option value="medium">{tPriority('medium')}</option>
                <option value="low">{tPriority('low')}</option>
              </select>
              {tags.length > 0 && (
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="w-full px-2.5 py-2 sm:py-1.5 rounded-lg border border-slate-300 bg-white text-sm"
                >
                  <option value="">{t('allTags')}</option>
                  {tags.map((tg) => (
                    <option key={tg.id} value={tg.name}>
                      #{tg.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Items list */}
          {loading ? (
            <div className="text-sm text-slate-500 p-4">{t('loading')}</div>
          ) : items.length === 0 ? (
            !trashMode && !hasActiveFilters ? (
              <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 text-center space-y-3">
                <h2 className="text-base font-semibold text-slate-900">{t('emptyRepoTitle')}</h2>
                <p className="text-xs sm:text-sm text-slate-500 max-w-lg mx-auto">
                  {t('emptyRepoHint')}
                </p>
                {canWrite && (
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setEditorState({ open: true, kind: 'case', editing: null })
                      }
                      className="px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs sm:text-sm font-medium hover:bg-indigo-700 cursor-pointer"
                    >
                      {t('newCase')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditorState({ open: true, kind: 'checklist', editing: null })
                      }
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs sm:text-sm font-medium hover:bg-emerald-700 cursor-pointer"
                    >
                      {t('newChecklist')}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
                {t('emptyRepoFiltered')}
              </div>
            )
          ) : (
            <div className="space-y-2">
              {!trashMode && (canWrite || canRun) && items.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                  <label className="inline-flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        items.length > 0 &&
                        items.every((it) => selectedIds.includes(it.id))
                      }
                      onChange={toggleSelectAll}
                    />
                    <span>
                      {t('bulkSelectAll')} ({items.length})
                    </span>
                  </label>
                  {selectedIds.length > 0 && (
                    <span className="font-semibold text-indigo-700">
                      {t('bulkSelectedCount')}: {selectedIds.length}
                    </span>
                  )}
                </div>
              )}

              {!trashMode && selectedIds.length > 0 && (
                <div className="sticky top-2 z-20 p-2.5 rounded-xl bg-indigo-50 border border-indigo-200 shadow-sm flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2 py-1 rounded-md bg-indigo-600 text-white font-semibold">
                    {t('bulkSelectedCount')}: {selectedIds.length}
                  </span>
                  {canWrite && (
                    <>
                      <select
                        disabled={bulkBusy}
                        value=""
                        onChange={(e) => {
                          const v = e.target.value;
                          if (!v) return;
                          void handleBulkMove(v === '__root__' ? null : v);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-slate-800 font-medium"
                      >
                        <option value="">{t('bulkMoveTo')}</option>
                        <option value="__root__">{t('rootItems')}</option>
                        {suites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.title}
                          </option>
                        ))}
                      </select>
                      <select
                        disabled={bulkBusy}
                        value=""
                        onChange={(e) => {
                          const v = e.target.value as Priority | '';
                          if (!v) return;
                          void handleBulkPriority(v);
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-slate-800 font-medium"
                      >
                        <option value="">{t('bulkSetPriority')}</option>
                        <option value="critical">{tPriority('critical')}</option>
                        <option value="high">{tPriority('high')}</option>
                        <option value="medium">{tPriority('medium')}</option>
                        <option value="low">{tPriority('low')}</option>
                      </select>
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={openBulkTagsPrompt}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-slate-700 font-medium hover:bg-indigo-100 cursor-pointer"
                      >
                        {t('bulkAddTags')}
                      </button>
                    </>
                  )}
                  {canRun && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={openBulkRunPrompt}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 text-white font-medium hover:bg-indigo-700 cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>{t('bulkStartRun')}</span>
                    </button>
                  )}
                  {canWrite && (
                    <button
                      type="button"
                      disabled={bulkBusy}
                      onClick={() =>
                        setConfirmAction({
                          title: t('confirmDeleteTitle'),
                          message: `${t('bulkConfirmTrash')} (${selectedIds.length})`,
                          run: handleBulkTrash,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-white text-rose-700 font-medium hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t('bulkTrash')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="ml-auto px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {t('bulkClear')}
                  </button>
                </div>
              )}

              {items.map((item) => {
                const isChecked = selectedIds.includes(item.id);
                return (
                <div
                  key={item.id}
                  draggable={!trashMode && canWrite}
                  onDragStart={(e) => {
                    if (trashMode || !canWrite) return;
                    const ids = isChecked && selectedIds.length > 0 ? selectedIds : [item.id];
                    setDraggingIds(ids);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', ids.join(','));
                  }}
                  onDragEnd={() => {
                    setDraggingIds([]);
                    setDropTargetSuite(null);
                  }}
                  className={`bg-white rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isChecked
                      ? 'border-indigo-400 bg-indigo-50/30'
                      : 'border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {!trashMode && (canWrite || canRun) && (
                      <div className="flex items-center gap-1 pt-0.5 shrink-0">
                        {canWrite && (
                          <span
                            title="Drag to folder"
                            className="hidden lg:inline-flex text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing"
                          >
                            <GripVertical className="w-4 h-4" />
                          </span>
                        )}
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelectItem(item.id)}
                          className="cursor-pointer"
                        />
                      </div>
                    )}
                    <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded">
                        {item.code}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                          item.kind === 'checklist'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {item.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                          PRIORITY_BADGE[item.priority]
                        }`}
                      >
                        {tPriority(item.priority)}
                      </span>
                      <span className="text-xs text-slate-400">
                        {item.kind === 'case'
                          ? `${item.stepCount} ${t('stepsCount')}`
                          : `${item.checklistItemCount} ${t('itemsCount')}`}
                      </span>
                    </div>

                    <div className="font-medium text-sm text-slate-900 truncate">
                      {item.title}
                    </div>

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"
                          >
                            #{tag}
                          </span>
                        ))}
                      </div>
                    )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!trashMode ? (
                      <>
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(item.id)}
                              title={t('edit')}
                              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer flex items-center gap-1"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">{t('edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyItem(item.id)}
                              title={t('copy')}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmAction({
                                  title: t('confirmDeleteTitle'),
                                  message: `${item.code} (${item.title}): ${t('confirmDeleteItem')}`,
                                  run: () => handleTrashItem(item.id),
                                })
                              }
                              title={t('delete')}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => handleRestoreItem(item.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-medium hover:bg-emerald-100 cursor-pointer flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t('restore')}</span>
                          </button>
                        )}
                        {canPurge && (
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                title: t('confirmDeleteTitle'),
                                message: `${item.code} (${item.title}): ${t('confirmPurgeItem')}`,
                                run: () => handlePurgeItem(item.id),
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-xs font-medium hover:bg-rose-100 cursor-pointer"
                          >
                            {t('purge')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {editorState.open && (
        <ItemEditorModal
          projectId={projectId}
          suites={suites}
          initialKind={editorState.kind}
          initialSuiteId={
            selectedSuite !== 'all' && selectedSuite !== 'root' ? selectedSuite : null
          }
          editingItem={editorState.editing}
          onClose={() => setEditorState({ ...editorState, open: false })}
          onSaved={() => {
            setEditorState({ ...editorState, open: false });
            void loadData();
          }}
        />
      )}

      {csvOpen && (
        <CsvImportModal
          projectId={projectId}
          onClose={() => setCsvOpen(false)}
          onImported={() => void loadData()}
        />
      )}

      <PromptModal
        open={promptState !== null}
        title={promptState?.title ?? ''}
        description={promptState?.description}
        label={promptState?.label ?? ''}
        placeholder={promptState?.placeholder}
        initialValue={promptState?.initialValue}
        confirmLabel={promptState?.confirmLabel ?? t('save')}
        cancelLabel={t('cancel')}
        loading={promptLoading}
        onCancel={() => setPromptState(null)}
        onSubmit={async (val) => {
          if (!promptState) return;
          setPromptLoading(true);
          setActionError(null);
          try {
            await promptState.onSubmit(val);
            setPromptState(null);
          } catch (err) {
            setActionError(err instanceof Error ? err.message : 'Error');
            setPromptState(null);
          } finally {
            setPromptLoading(false);
          }
        }}
      />

      <ConfirmModal
        open={confirmAction !== null}
        title={confirmAction?.title ?? t('confirmDeleteTitle')}
        message={confirmAction?.message ?? ''}
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        loading={confirmLoading}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmLoading(true);
          try {
            await confirmAction.run();
            setConfirmAction(null);
          } finally {
            setConfirmLoading(false);
          }
        }}
      />
    </div>
  );
}
