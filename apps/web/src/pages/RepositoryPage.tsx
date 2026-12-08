import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpLeft,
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
  MoreVertical,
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
import { ItemDetailSheet } from '../components/ItemDetailSheet';
import { ItemEditorModal } from '../components/ItemEditorModal';
import { SharedStepsModal } from '../components/SharedStepsModal';
import { PromptModal } from '../components/PromptModal';
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '../components/ui';
import { AppSelect } from '../components/ui/Select';
import { useI18n } from '../i18n';
import {
  can,
  type Priority,
  type Project,
  type ProjectCustomField,
  type PublicUser,
  type Suite,
  type TestItemDetail,
  type TestItemKind,
  type TestItemSummary,
} from '../types';

interface RepositoryPageProps {
  projectId: string;
  user: PublicUser;
  initialItemId?: string | null;
  onNavigate: (path: string) => void;
}

const PRIORITY_BADGE: Record<Priority, string> = {
  critical: 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300',
  high: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300',
  medium: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
  low: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function RepositoryPage({
  projectId,
  user,
  initialItemId,
  onNavigate,
}: RepositoryPageProps) {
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
  const [customFields, setCustomFields] = useState<ProjectCustomField[]>([]);
  const [cfFilterKey, setCfFilterKey] = useState('');
  const [cfFilterValue, setCfFilterValue] = useState('');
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
  const [sharedStepsOpen, setSharedStepsOpen] = useState(false);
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
  const [detailItem, setDetailItem] = useState<TestItemDetail | null>(null);
  const [draggingSuiteId, setDraggingSuiteId] = useState<string | null>(null);
  const [suiteDropTarget, setSuiteDropTarget] = useState<
    | { suiteId: string; zone: 'before' | 'inside' | 'after' }
    | { root: true }
    | null
  >(null);

  const canWrite = can(user.role, 'items.write');
  const canPurge = can(user.role, 'items.purge');
  const canRun = can(user.role, 'runs.write');

  useEffect(() => {
    setSelectedIds([]);
  }, [projectId, selectedSuite, trashMode]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [projRes, suiteRes, tagRes, cfRes, itemsRes] = await Promise.all([
        api.getProject(projectId),
        api.listSuites(projectId),
        api.listTags(projectId),
        api.listCustomFields(projectId).catch(() => ({ fields: [] as ProjectCustomField[] })),
        api.listItems(projectId, {
          suiteId: trashMode || selectedSuite === 'all' ? undefined : selectedSuite,
          kind: kindFilter || undefined,
          priority: priorityFilter || undefined,
          tag: tagFilter || undefined,
          q: searchQ || undefined,
          cfKey: cfFilterKey || undefined,
          cfValue: cfFilterValue || undefined,
          deleted: trashMode,
        }),
      ]);
      setProject(projRes.project);
      setSuites(suiteRes.suites);
      setTags(tagRes.tags);
      setCustomFields(cfRes.fields);
      setItems(itemsRes.items);
    } finally {
      setLoading(false);
    }
  }, [projectId, selectedSuite, trashMode, kindFilter, priorityFilter, tagFilter, searchQ, cfFilterKey, cfFilterValue]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const deepItemId =
      initialItemId ?? new URLSearchParams(window.location.search).get('item');
    if (!deepItemId) return;
    api
      .getItem(deepItemId)
      .then((res) => setDetailItem(res.item))
      .catch(() => {});
  }, [projectId, initialItemId]);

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

  const handleOpenDetail = async (itemId: string) => {
    try {
      const res = await api.getItem(itemId);
      setDetailItem(res.item);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Error');
    }
  };

  const handleSuiteDrop = async (
    draggedId: string,
    targetSuite: Suite | null,
    zone: 'before' | 'inside' | 'after',
  ) => {
    setActionError(null);
    let targetParentId: string | null = null;
    let position = 0;

    if (!targetSuite) {
      targetParentId = null;
      position = suites.filter((s) => s.parentId === null && s.id !== draggedId).length;
    } else if (zone === 'inside') {
      targetParentId = targetSuite.id;
      position = suites.filter((s) => s.parentId === targetSuite.id && s.id !== draggedId).length;
    } else {
      targetParentId = targetSuite.parentId;
      const siblings = suites.filter(
        (s) => s.parentId === targetParentId && s.id !== draggedId,
      );
      const targetIdx = siblings.findIndex((s) => s.id === targetSuite.id);
      position = targetIdx === -1 ? siblings.length : zone === 'before' ? targetIdx : targetIdx + 1;
    }

    try {
      await api.reorderSuite(projectId, {
        suiteId: draggedId,
        targetParentId,
        position,
      });
      if (targetParentId) {
        setExpandedSuites((prev) => new Set(prev).add(targetParentId!));
      }
      await loadData();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to move folder');
    }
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
      const isSuiteDrop =
        suiteDropTarget && 'suiteId' in suiteDropTarget && suiteDropTarget.suiteId === s.id
          ? suiteDropTarget.zone
          : null;

      return (
        <div key={s.id}>
          <div
            draggable={canWrite && !trashMode}
            onDragStart={(e) => {
              if (!canWrite || trashMode) return;
              e.stopPropagation();
              setDraggingSuiteId(s.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-testfed-suite', s.id);
            }}
            onDragEnd={() => {
              setDraggingSuiteId(null);
              setSuiteDropTarget(null);
            }}
            className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-md text-sm cursor-pointer transition-colors ${
              dropTargetSuite === s.id || isSuiteDrop === 'inside'
                ? 'ring-2 ring-indigo-400 bg-indigo-50 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200 font-medium'
                : isSuiteDrop === 'before'
                  ? 'border-t-2 border-indigo-600 dark:border-indigo-400 bg-indigo-50/50 dark:bg-indigo-500/10'
                  : isSuiteDrop === 'after'
                    ? 'border-b-2 border-indigo-600 dark:border-indigo-400 bg-indigo-50/50 dark:bg-indigo-500/10'
                    : isSelected
                      ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-medium'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            onDragOver={(e) => {
              if (!canWrite || trashMode) return;
              if (draggingIds.length > 0) {
                e.preventDefault();
                setDropTargetSuite(s.id);
              } else if (draggingSuiteId && draggingSuiteId !== s.id) {
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = (e.clientY - rect.top) / Math.max(rect.height, 1);
                const zone = ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
                setSuiteDropTarget({ suiteId: s.id, zone });
              }
            }}
            onDragLeave={() => {
              if (dropTargetSuite === s.id) setDropTargetSuite(null);
              if (
                suiteDropTarget &&
                'suiteId' in suiteDropTarget &&
                suiteDropTarget.suiteId === s.id
              ) {
                setSuiteDropTarget(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDropTargetSuite(null);
              const activeZone =
                suiteDropTarget && 'suiteId' in suiteDropTarget && suiteDropTarget.suiteId === s.id
                  ? suiteDropTarget.zone
                  : 'inside';
              setSuiteDropTarget(null);
              if (!canWrite || trashMode) return;
              if (draggingIds.length > 0) {
                const ids = [...draggingIds];
                setDraggingIds([]);
                void handleBulkMove(s.id, ids);
              } else if (draggingSuiteId && draggingSuiteId !== s.id) {
                const dragged = draggingSuiteId;
                setDraggingSuiteId(null);
                void handleSuiteDrop(dragged, s, activeZone);
              }
            }}
            onClick={() => {
              setTrashMode(false);
              setSelectedSuite(s.id);
              setMobileDrawerOpen(false);
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(s.id);
                  }}
                  className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}
              {isSelected || isExpanded ? (
                <FolderOpen className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="w-3.5 h-3.5 shrink-0 text-amber-500/80" />
              )}
              <span className="truncate">{s.title}</span>
              <span className="text-[11px] text-slate-400 shrink-0">({s.itemCount})</span>
            </div>

            {canWrite && (
              <div
                className={`${
                  isSelected
                    ? 'flex'
                    : 'flex lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100'
                } items-center shrink-0 transition-opacity`}
                onClick={(e) => e.stopPropagation()}
              >
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('suiteActions')}
                      title={t('suiteActions')}
                      className="p-1 rounded-md text-slate-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-100/70 dark:hover:bg-indigo-500/20 cursor-pointer"
                    >
                      <MoreVertical className="w-3.5 h-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => openCreateSuitePrompt(s.id)}>
                      <FolderPlus className="w-3.5 h-3.5" />
                      <span>{t('newSuite')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void handleCopySuite(s.id)}>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t('copySuite')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => openRenameSuitePrompt(s)}>
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>{t('renameSuite')}</span>
                    </DropdownMenuItem>
                    {s.parentId !== null && (
                      <DropdownMenuItem onSelect={() => void handleSuiteDrop(s.id, null, 'after')}>
                        <ArrowUpLeft className="w-3.5 h-3.5" />
                        <span>{t('moveToRoot')}</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      destructive
                      onSelect={() =>
                        setConfirmAction({
                          title: t('confirmDeleteTitle'),
                          message: `${s.title}: ${t('confirmDeleteSuite')}`,
                          run: () => handleDeleteSuite(s.id),
                        })
                      }
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('delete')}</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            )}
          </div>
          {hasChildren && isExpanded && (
            <div className="ml-3 pl-1 border-l border-slate-200 dark:border-slate-800">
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
              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-medium'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{t('allItems')}</span>
        </button>
        <button
          type="button"
          onDragOver={(e) => {
            if (!canWrite || trashMode) return;
            if (draggingIds.length > 0) {
              e.preventDefault();
              setDropTargetSuite('root');
            } else if (draggingSuiteId) {
              e.preventDefault();
              setSuiteDropTarget({ root: true });
            }
          }}
          onDragLeave={() => {
            if (dropTargetSuite === 'root') setDropTargetSuite(null);
            if (suiteDropTarget && 'root' in suiteDropTarget) setSuiteDropTarget(null);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDropTargetSuite(null);
            setSuiteDropTarget(null);
            if (!canWrite || trashMode) return;
            if (draggingIds.length > 0) {
              const ids = [...draggingIds];
              setDraggingIds([]);
              void handleBulkMove(null, ids);
            } else if (draggingSuiteId) {
              const dragged = draggingSuiteId;
              setDraggingSuiteId(null);
              void handleSuiteDrop(dragged, null, 'after');
            }
          }}
          onClick={() => {
            setTrashMode(false);
            setSelectedSuite('root');
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center gap-2 text-left px-2.5 py-1.5 rounded-md text-sm cursor-pointer transition-colors ${
            dropTargetSuite === 'root' || (suiteDropTarget && 'root' in suiteDropTarget)
              ? 'ring-2 ring-indigo-400 bg-indigo-50 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-200 font-medium'
              : !trashMode && selectedSuite === 'root'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-medium'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Inbox className="w-3.5 h-3.5 shrink-0" />
          <span>{t('rootItems')}</span>
        </button>
      </div>

      <div
        className={`pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 rounded-lg transition-colors ${
          suiteDropTarget && 'root' in suiteDropTarget ? 'bg-indigo-50/40 dark:bg-indigo-500/10' : ''
        }`}
        onDragOver={(e) => {
          if (!canWrite || trashMode || !draggingSuiteId) return;
          e.preventDefault();
          setSuiteDropTarget({ root: true });
        }}
        onDrop={(e) => {
          if (!canWrite || trashMode || !draggingSuiteId) return;
          e.preventDefault();
          setSuiteDropTarget(null);
          const dragged = draggingSuiteId;
          setDraggingSuiteId(null);
          void handleSuiteDrop(dragged, null, 'after');
        }}
      >
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('sidebarFoldersHeader')}
          </span>
          {canWrite && (
            <button
              type="button"
              onClick={() => openCreateSuitePrompt(null)}
              className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25 text-[11px] font-medium cursor-pointer"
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

      <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            setTrashMode(true);
            setMobileDrawerOpen(false);
          }}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm cursor-pointer ${
            trashMode
              ? 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 font-medium'
              : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Trash2 className="w-4 h-4" />
          <span>{t('trash')}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4 uikit-liquid-scope">
      {/* Breadcrumb */}
      <div className="flex items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
        <button
          type="button"
          onClick={() => onNavigate('/projects')}
          className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] cursor-pointer transition-colors"
        >
          {t('projects')}
        </button>
        <span>/</span>
        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
          {project?.name ?? '...'}
        </span>
      </div>

      {/* Header + Sub-nav */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="lg:hidden p-2 rounded-[10px] border border-black/[0.08] dark:border-white/[0.10] bg-[var(--surface-card)] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="hidden md:flex items-center gap-2.5">
            <span className="px-2 py-0.5 rounded-md bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/18 dark:text-[#0A84FF] font-mono text-xs font-semibold">
              {project?.key ?? '...'}
            </span>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              {project?.name ?? t('loading')}
            </h1>
          </div>
        </div>

        <div className="hidden md:inline-flex uikit-segmented">
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/repository`)}
            className="uikit-segment uikit-segment-active px-3 py-1 text-xs cursor-pointer"
          >
            {t('repository')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/runs`)}
            className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            {t('testRuns')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/automation`)}
            className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            {t('navAutomation')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate(`/projects/${projectId}/dashboard`)}
            className="uikit-segment px-3 py-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            {t('navDashboard')}
          </button>
        </div>
      </div>

      {/* Action bar */}
      {actionError && (
        <div className="p-3 rounded-xl bg-[#FF3B30]/10 dark:bg-[#FF453A]/15 border border-[#FF3B30]/25 dark:border-[#FF453A]/35 text-[#FF3B30] dark:text-[#FF453A] text-xs">
          {actionError}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canWrite && (
          <>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() =>
                setEditorState({ open: true, kind: 'case', editing: null })
              }
              className="whitespace-nowrap !bg-[#007AFF] hover:!bg-[#0066D6] dark:!bg-[#0A84FF] dark:hover:!bg-[#409CFF] !rounded-[10px] !shadow-[0_1px_2px_rgba(0,122,255,0.28)]"
            >
              <span className="sm:hidden">{t('newCaseShort')}</span>
              <span className="hidden sm:inline">{t('newCase')}</span>
            </Button>
            <Button
              type="button"
              variant="success"
              size="sm"
              onClick={() =>
                setEditorState({ open: true, kind: 'checklist', editing: null })
              }
              className="whitespace-nowrap !bg-[#34C759] hover:!bg-[#2BB34D] dark:!bg-[#30D158] dark:hover:!bg-[#28B94C] !rounded-[10px]"
            >
              <span className="sm:hidden">{t('newChecklistShort')}</span>
              <span className="hidden sm:inline">{t('newChecklist')}</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setCsvOpen(true)}
              className="hidden md:inline-flex !rounded-[10px] !bg-black/[0.05] dark:!bg-white/[0.08] !text-[#1D1D1F] dark:!text-[#F5F5F7] hover:!bg-black/[0.09] dark:hover:!bg-white/[0.14]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{t('importCsv')}</span>
            </Button>
          </>
        )}
        <div className="hidden md:inline-block">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="!rounded-[10px] !bg-black/[0.05] dark:!bg-white/[0.08] !text-[#1D1D1F] dark:!text-[#F5F5F7] hover:!bg-black/[0.09] dark:hover:!bg-white/[0.14]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('exportBtn')}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[#86868B]" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {(() => {
                const exportFilters = {
                  kind: kindFilter || undefined,
                  priority: priorityFilter || undefined,
                  tag: tagFilter || undefined,
                  q: searchQ || undefined,
                };
                return (
                  <>
                    <DropdownMenuItem asChild>
                      <a href={api.exportCsvUrl(projectId, selectedSuite, exportFilters)}>
                        {t('exportCsv')} (.csv)
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a href={api.exportXlsxUrl(projectId, selectedSuite, exportFilters)}>
                        {t('exportXlsx')} (.xlsx)
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a href={api.exportJsonUrl(projectId, selectedSuite, exportFilters)}>
                        {t('exportJson')} (.json)
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild>
                      <a href={api.exportMarkdownUrl(projectId, selectedSuite, exportFilters)}>
                        {t('exportMd')} (.md)
                      </a>
                    </DropdownMenuItem>
                  </>
                );
              })()}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setSharedStepsOpen(true)}
          className="hidden md:inline-flex whitespace-nowrap !rounded-[10px] !bg-black/[0.05] dark:!bg-white/[0.08] !text-[#1D1D1F] dark:!text-[#F5F5F7] hover:!bg-black/[0.09] dark:hover:!bg-white/[0.14]"
        >
          <span>{t('sharedStepsTitle')}</span>
        </Button>
        {canRun && (
          <button
            type="button"
            onClick={openQuickRunPrompt}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#007AFF]/25 dark:border-[#0A84FF]/35 bg-[#007AFF]/12 dark:bg-[#0A84FF]/18 text-[#007AFF] dark:text-[#0A84FF] text-xs sm:text-sm font-semibold hover:bg-[#007AFF]/20 dark:hover:bg-[#0A84FF]/28 cursor-pointer md:ml-auto whitespace-nowrap transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span className="sm:hidden">{t('startRunShort')}</span>
            <span className="hidden sm:inline">{t('startRun')}</span>
          </button>
        )}
      </div>

      {/* 2-pane workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className="hidden lg:block lg:col-span-3 p-3.5 uikit-card">
          {sidebarContent}
        </Card>

        {mobileDrawerOpen && (
          <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 lg:hidden flex">
            <div className="w-72 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full p-4 shadow-xl overflow-y-auto">
              <div className="flex justify-end mb-2">
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1 text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {sidebarContent}
            </div>
            <div
              className="flex-1 bg-slate-900/40 dark:bg-black/60"
              onClick={() => setMobileDrawerOpen(false)}
            />
          </div>
        )}

        <section className="lg:col-span-9 space-y-3">
          {trashMode && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-rose-900 dark:text-rose-200">{t('trashBannerTitle')}</div>
                <div className="text-xs text-rose-700 dark:text-rose-300">{t('trashBannerHint')}</div>
              </div>
              <button
                type="button"
                onClick={() => setTrashMode(false)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-500/20 cursor-pointer"
              >
                {t('backToActive')}
              </button>
            </div>
          )}

          {/* Filters */}
          <Card className="p-2.5 sm:p-3 space-y-2 uikit-card">
            <div className="space-y-2 sm:space-y-0 sm:flex sm:flex-wrap lg:flex-nowrap sm:items-center sm:gap-2">
              <div className="flex items-center gap-2 sm:flex-1 sm:min-w-[180px]">
                <div className="relative flex-1 min-w-0">
                  <Input
                    type="text"
                    uiSize="sm"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                    placeholder={t('search')}
                    className={`w-full ${searchQ ? 'pr-8' : ''}`}
                  />
                  {searchQ && (
                    <button
                      type="button"
                      aria-label={t('clearSearch')}
                      onClick={() => setSearchQ('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  className={`sm:hidden inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium shrink-0 cursor-pointer ${
                    mobileFiltersOpen || kindFilter || priorityFilter || tagFilter
                      ? 'border-indigo-300 dark:border-indigo-500/40 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{t('filtersBtn')}</span>
                </button>
              </div>
              <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} sm:block sm:w-36 sm:shrink-0`}>
                <AppSelect
                  value={kindFilter}
                  onValueChange={setKindFilter}
                  className="w-full"
                  options={[
                    { value: '', label: t('allKinds') },
                    { value: 'case', label: t('kindCase') },
                    { value: 'checklist', label: t('kindChecklist') },
                  ]}
                />
              </div>
              <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} sm:block sm:w-44 sm:shrink-0`}>
                <AppSelect
                  value={priorityFilter}
                  onValueChange={setPriorityFilter}
                  className="w-full"
                  options={[
                    { value: '', label: t('allPriorities') },
                    { value: 'critical', label: tPriority('critical') },
                    { value: 'high', label: tPriority('high') },
                    { value: 'medium', label: tPriority('medium') },
                    { value: 'low', label: tPriority('low') },
                  ]}
                />
              </div>
              {tags.length > 0 && (
                <div className={`${mobileFiltersOpen ? 'block' : 'hidden'} sm:block sm:w-36 sm:shrink-0`}>
                  <AppSelect
                    value={tagFilter}
                    onValueChange={setTagFilter}
                    className="w-full"
                    options={[
                      { value: '', label: t('allTags') },
                      ...tags.map((tg) => ({ value: tg.name, label: `#${tg.name}` })),
                    ]}
                  />
                </div>
              )}
            </div>
            {customFields.length > 0 && (
              <div
                className={`${mobileFiltersOpen ? 'flex' : 'hidden'} sm:flex gap-2 sm:pt-2 sm:border-t sm:border-slate-100 dark:sm:border-slate-800`}
              >
                <div className="w-48 shrink-0">
                  <AppSelect
                    size="sm"
                    className="w-full"
                    value={cfFilterKey}
                    onValueChange={(val) => {
                      setCfFilterKey(val);
                      setCfFilterValue('');
                    }}
                    options={[
                      { value: '', label: t('allCustomFields') },
                      ...customFields.map((cf) => ({ value: cf.fieldKey, label: cf.name })),
                    ]}
                  />
                </div>
                {cfFilterKey &&
                  (() => {
                    const activeCf = customFields.find((f) => f.fieldKey === cfFilterKey);
                    if (activeCf?.fieldType === 'select') {
                      return (
                        <div className="w-48 shrink-0">
                          <AppSelect
                            size="sm"
                            className="w-full"
                            value={cfFilterValue}
                            onValueChange={setCfFilterValue}
                            options={[
                              { value: '', label: '—' },
                              ...activeCf.options.map((o) => ({ value: o, label: o })),
                            ]}
                          />
                        </div>
                      );
                    }
                    if (activeCf?.fieldType === 'boolean') {
                      return (
                        <div className="w-36 shrink-0">
                          <AppSelect
                            size="sm"
                            className="w-full"
                            value={cfFilterValue}
                            onValueChange={setCfFilterValue}
                            options={[
                              { value: '', label: '—' },
                              { value: 'true', label: '✓' },
                              { value: 'false', label: '✗' },
                            ]}
                          />
                        </div>
                      );
                    }
                    return (
                      <Input
                        uiSize="sm"
                        type="text"
                        value={cfFilterValue}
                        onChange={(e) => setCfFilterValue(e.target.value)}
                        placeholder={t('customFieldFilterValuePlaceholder')}
                        className="max-w-xs"
                      />
                    );
                  })()}
              </div>
            )}
          </Card>

          {/* Items list */}
          {loading ? (
            <div className="text-sm text-slate-500 dark:text-slate-400 p-4">{t('loading')}</div>
          ) : items.length === 0 ? (
            !trashMode && !hasActiveFilters ? (
              <Card className="p-6 sm:p-8 text-center space-y-3">
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t('emptyRepoTitle')}</h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
                  {t('emptyRepoHint')}
                </p>
                {canWrite && (
                  <div className="flex flex-wrap justify-center gap-2 pt-1">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setEditorState({ open: true, kind: 'case', editing: null })
                      }
                    >
                      {t('newCase')}
                    </Button>
                    <Button
                      type="button"
                      variant="success"
                      size="sm"
                      onClick={() =>
                        setEditorState({ open: true, kind: 'checklist', editing: null })
                      }
                    >
                      {t('newChecklist')}
                    </Button>
                  </div>
                )}
              </Card>
            ) : (
              <Card className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 space-y-3">
                <p>{t('emptyRepoFiltered')}</p>
                {hasActiveFilters && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearchQ('');
                      setKindFilter('');
                      setPriorityFilter('');
                      setTagFilter('');
                      setCfFilterKey('');
                      setCfFilterValue('');
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{t('resetFiltersBtn')}</span>
                  </Button>
                )}
              </Card>
            )
          ) : (
            <div className="space-y-2">
              {!trashMode && (canWrite || canRun) && items.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.08] dark:border-white/[0.10] rounded-xl text-xs">
                  <label className="inline-flex items-center gap-2 font-medium text-[#1D1D1F] dark:text-[#F5F5F7] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        items.length > 0 &&
                        items.every((it) => selectedIds.includes(it.id))
                      }
                      onChange={toggleSelectAll}
                      className="accent-[#007AFF] dark:accent-[#0A84FF]"
                    />
                    <span>
                      {t('bulkSelectAll')} ({items.length})
                    </span>
                  </label>
                  {selectedIds.length > 0 && (
                    <span className="font-semibold text-[#007AFF] dark:text-[#0A84FF]">
                      {t('bulkSelectedCount')}: {selectedIds.length}
                    </span>
                  )}
                </div>
              )}

              {!trashMode && selectedIds.length > 0 && (
                <div className="sticky top-16 z-20 p-2.5 rounded-2xl bg-white/90 dark:bg-[#1C1C1E]/90 backdrop-blur-md border border-[#007AFF]/30 dark:border-[#0A84FF]/40 shadow-sm flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg bg-[#007AFF] dark:bg-[#0A84FF] text-white font-semibold">
                    {t('bulkSelectedCount')}: {selectedIds.length}
                  </span>
                  {canWrite && (
                    <>
                      <AppSelect
                        disabled={bulkBusy}
                        size="sm"
                        value=""
                        placeholder={t('bulkMoveTo')}
                        onValueChange={(v) => {
                          if (!v) return;
                          void handleBulkMove(v === '__root__' ? null : v);
                        }}
                        className="border-indigo-200 dark:border-indigo-500/40 font-medium min-w-[160px]"
                        options={[
                          { value: '__root__', label: t('rootItems') },
                          ...suites.map((s) => ({ value: s.id, label: s.title })),
                        ]}
                      />
                      <AppSelect
                        disabled={bulkBusy}
                        size="sm"
                        value=""
                        placeholder={t('bulkSetPriority')}
                        onValueChange={(v) => {
                          if (!v) return;
                          void handleBulkPriority(v as Priority);
                        }}
                        className="border-indigo-200 dark:border-indigo-500/40 font-medium min-w-[130px]"
                        options={[
                          { value: 'critical', label: tPriority('critical') },
                          { value: 'high', label: tPriority('high') },
                          { value: 'medium', label: tPriority('medium') },
                          { value: 'low', label: tPriority('low') },
                        ]}
                      />
                      <button
                        type="button"
                        disabled={bulkBusy}
                        onClick={openBulkTagsPrompt}
                        className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 font-medium hover:bg-indigo-100 dark:hover:bg-indigo-500/20 cursor-pointer"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-500/40 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 font-medium hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{t('bulkTrash')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedIds([])}
                    className="ml-auto px-2 py-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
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
                  className={`uikit-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isChecked
                      ? '!border-[#007AFF] dark:!border-[#0A84FF] !bg-[#007AFF]/[0.05] dark:!bg-[#0A84FF]/[0.10]'
                      : 'hover:!border-black/[0.16] dark:hover:!border-white/[0.18]'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {!trashMode && (canWrite || canRun) && (
                      <div className="flex items-center gap-1 pt-0.5 shrink-0">
                        {canWrite && (
                          <span
                            title="Drag to folder"
                            className="hidden lg:inline-flex text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-400 cursor-grab active:cursor-grabbing"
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
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleOpenDetail(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleOpenDetail(item.id);
                        }
                      }}
                      className="space-y-1 min-w-0 flex-1 cursor-pointer group/card"
                    >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 px-1.5 py-0.5 rounded">
                        {item.code}
                      </span>
                      <span
                        className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${
                          item.kind === 'checklist'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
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
                      <span className="text-xs text-slate-400 dark:text-slate-500">
                        {item.kind === 'case'
                          ? `${item.stepCount} ${t('stepsCount')}`
                          : `${item.checklistItemCount} ${t('itemsCount')}`}
                      </span>
                    </div>

                    <div className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate group-hover/card:text-indigo-700 dark:group-hover/card:text-indigo-400 transition-colors">
                      {item.title}
                    </div>

                    {item.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span
                            key={tag}
                            className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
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
                              className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer flex items-center gap-1"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span className="hidden sm:inline">{t('edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyItem(item.id)}
                              title={t('copy')}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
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
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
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
                            className="px-2.5 py-1.5 rounded-lg border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-medium hover:bg-emerald-100 dark:hover:bg-emerald-500/25 cursor-pointer flex items-center gap-1"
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
                            className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-100 dark:hover:bg-rose-500/25 cursor-pointer"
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

      <ItemDetailSheet
        item={detailItem}
        suites={suites}
        customFields={customFields}
        canWrite={canWrite}
        currentUser={user}
        onClose={() => setDetailItem(null)}
        onEdit={(item) => {
          setDetailItem(null);
          setEditorState({ open: true, kind: item.kind, editing: item });
        }}
        onDelete={(item) => {
          setDetailItem(null);
          setConfirmAction({
            title: t('confirmDeleteTitle'),
            message: `${item.code} (${item.title}): ${t('confirmDeleteItem')}`,
            run: () => handleTrashItem(item.id),
          });
        }}
      />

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
          onDelete={
            canWrite
              ? (item) => {
                  setEditorState({ ...editorState, open: false });
                  setConfirmAction({
                    title: t('confirmDeleteTitle'),
                    message: `${item.code} (${item.title}): ${t('confirmDeleteItem')}`,
                    run: () => handleTrashItem(item.id),
                  });
                }
              : undefined
          }
        />
      )}

      {csvOpen && (
        <CsvImportModal
          projectId={projectId}
          suites={suites}
          onClose={() => setCsvOpen(false)}
          onImported={() => void loadData()}
        />
      )}

      <SharedStepsModal
        open={sharedStepsOpen}
        onOpenChange={setSharedStepsOpen}
        projectId={projectId}
        canWrite={canWrite}
      />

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
