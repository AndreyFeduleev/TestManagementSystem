import React, { useEffect, useState } from 'react';
import { Copy, FolderKanban, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
import { Button, Card, Dialog, Input } from '../components/ui';
import { useI18n } from '../i18n';
import {
  can,
  type Project,
  type ProjectMemberOption,
  type PublicUser,
} from '../types';

interface ProjectsPageProps {
  user: PublicUser;
  onNavigate: (path: string) => void;
}

export function ProjectsPage({ user, onNavigate }: ProjectsPageProps) {
  const { t, tRole, formatError } = useI18n();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [editTarget, setEditTarget] = useState<Project | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSaving, setEditSaving] = useState(false);

  const [cloneTarget, setCloneTarget] = useState<Project | null>(null);
  const [cloneKey, setCloneKey] = useState('');
  const [cloneName, setCloneName] = useState('');
  const [cloneDesc, setCloneDesc] = useState('');
  const [cloneError, setCloneError] = useState<string | null>(null);
  const [cloneSaving, setCloneSaving] = useState(false);

  const [membersTarget, setMembersTarget] = useState<Project | null>(null);
  const [viewersList, setViewersList] = useState<ProjectMemberOption[]>([]);
  const [selectedViewerIds, setSelectedViewerIds] = useState<string[]>([]);
  const [selectedMemberRoles, setSelectedMemberRoles] = useState<
    Record<string, 'lead' | 'tester' | 'viewer'>
  >({});
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersSaving, setMembersSaving] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);

  const [addViewerOpen, setAddViewerOpen] = useState(false);
  const [addViewerMode, setAddViewerMode] = useState<'invite' | 'manual'>('invite');
  const [newViewerEmail, setNewViewerEmail] = useState('');
  const [newViewerName, setNewViewerName] = useState('');
  const [newViewerPassword, setNewViewerPassword] = useState('');
  const [newViewerCreating, setNewViewerCreating] = useState(false);
  const [newViewerInviteUrl, setNewViewerInviteUrl] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.listProjects();
      setProjects(res.projects);
    } catch (err) {
      setLoadError(formatError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const validateProjectKey = (raw: string): string | null => {
    const trimmed = raw.trim();
    if (trimmed.length < 2 || trimmed.length > 16 || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(trimmed)) {
      return t('errProjectKeyFormat');
    }
    return null;
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const kErr = validateProjectKey(key);
    setKeyError(kErr);
    if (kErr) {
      return;
    }
    try {
      await api.createProject({ key: key.trim(), name, description: description || null });
      setKey('');
      setName('');
      setDescription('');
      setKeyError(null);
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleDelete = async (id: string) => {
    setDeleting(true);
    try {
      await api.deleteProject(id);
      setConfirmTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const canManage = can(user.role, 'projects.manage');
  const canEdit = can(user.role, 'projects.edit');
  const canDelete = can(user.role, 'projects.delete');

  const openEditModal = (p: Project) => {
    setEditTarget(p);
    setEditName(p.name);
    setEditDesc(p.description ?? '');
    setEditError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditSaving(true);
    setEditError(null);
    try {
      await api.updateProject(editTarget.id, {
        name: editName.trim(),
        description: editDesc.trim() || null,
      });
      setEditTarget(null);
      await load();
    } catch (err) {
      setEditError(formatError(err));
    } finally {
      setEditSaving(false);
    }
  };

  const openCloneModal = (p: Project) => {
    setCloneTarget(p);
    setCloneKey(`${p.key}_COPY`.slice(0, 16));
    setCloneName(`${p.name} (Copy)`);
    setCloneDesc(p.description ?? '');
    setCloneError(null);
  };

  const handleCloneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloneTarget) return;
    const kErr = validateProjectKey(cloneKey);
    if (kErr) {
      setCloneError(kErr);
      return;
    }
    setCloneSaving(true);
    setCloneError(null);
    try {
      await api.copyProject(cloneTarget.id, {
        key: cloneKey.trim(),
        name: cloneName.trim(),
        description: cloneDesc.trim() || null,
      });
      setCloneTarget(null);
      await load();
    } catch (err) {
      setCloneError(formatError(err));
    } finally {
      setCloneSaving(false);
    }
  };

  const openMembersModal = async (p: Project) => {
    setMembersTarget(p);
    setMembersLoading(true);
    setMembersError(null);
    setAddViewerOpen(false);
    setNewViewerInviteUrl(null);
    setNewViewerEmail('');
    setNewViewerName('');
    setNewViewerPassword('');
    try {
      const res = await api.getProjectMembers(p.id);
      const list = res.users ?? res.viewers;
      setViewersList(list);
      setSelectedViewerIds(res.memberIds);
      const roleMap: Record<string, 'lead' | 'tester' | 'viewer'> = {};
      for (const u of list) {
        if (u.role === 'lead' || u.role === 'tester' || u.role === 'viewer') {
          roleMap[u.id] = u.role;
        }
      }
      for (const m of res.members ?? []) {
        roleMap[m.userId] = m.role;
      }
      setSelectedMemberRoles(roleMap);
    } catch (err) {
      setMembersError(formatError(err));
    } finally {
      setMembersLoading(false);
    }
  };

  const handleCreateViewerInline = async () => {
    if (!membersTarget) return;
    setNewViewerCreating(true);
    setMembersError(null);
    setNewViewerInviteUrl(null);
    try {
      let createdUserId: string;
      if (addViewerMode === 'invite') {
        const res = await api.inviteUser({
          email: newViewerEmail.trim(),
          displayName: newViewerName.trim(),
          role: 'viewer',
        });
        createdUserId = res.user.id;
        setNewViewerInviteUrl(res.inviteUrl);
      } else {
        const res = await api.createUser({
          email: newViewerEmail.trim(),
          displayName: newViewerName.trim(),
          password: newViewerPassword,
          role: 'viewer',
        });
        createdUserId = res.user.id;
      }
      const updated = await api.getProjectMembers(membersTarget.id);
      setViewersList(updated.viewers);
      setSelectedViewerIds((prev) => Array.from(new Set([...prev, createdUserId])));
      setNewViewerEmail('');
      setNewViewerName('');
      setNewViewerPassword('');
      if (addViewerMode === 'manual') {
        setAddViewerOpen(false);
      }
    } catch (err) {
      setMembersError(formatError(err));
    } finally {
      setNewViewerCreating(false);
    }
  };

  const handleMembersSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!membersTarget) return;
    setMembersSaving(true);
    setMembersError(null);
    try {
      await api.updateProjectMembers(membersTarget.id, {
        members: selectedViewerIds.map((uid) => ({
          userId: uid,
          role: selectedMemberRoles[uid] ?? 'viewer',
        })),
      });
      setMembersTarget(null);
    } catch (err) {
      setMembersError(formatError(err));
    } finally {
      setMembersSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{t('projects')}</h1>
        {canManage && !showCreate && projects.length > 0 && (
          <Button variant="primary" onClick={() => setShowCreate(true)}>
            <Plus className="w-4 h-4" />
            <span>{t('newProject')}</span>
          </Button>
        )}
      </div>

      {showCreate && (
        <Card className="p-4 sm:p-5 shadow-sm">
          <form onSubmit={handleCreate} className="space-y-3.5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t('newProject')}</h2>
            {error && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {error}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('projectKey')} *
                </label>
                <Input
                  type="text"
                  required
                  maxLength={16}
                  placeholder={t('projectKeyPlaceholder')}
                  value={key}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase();
                    setKey(next);
                    if (keyError) setKeyError(validateProjectKey(next));
                  }}
                  className={`uppercase placeholder:normal-case ${
                    keyError
                      ? 'border-rose-400 focus:ring-rose-500 bg-rose-50/40 dark:bg-rose-500/10'
                      : ''
                  }`}
                />
                {keyError ? (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium mt-1">{keyError}</p>
                ) : (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('projectKeyHint')}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  {t('projectName')} *
                </label>
                <Input
                  type="text"
                  required
                  maxLength={120}
                  placeholder={t('projectNamePlaceholder')}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('projectNameHint')}</p>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectDesc')}
              </label>
              <Input
                type="text"
                placeholder={t('projectDescPlaceholder')}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="outline" onClick={() => setShowCreate(false)}>
                {t('cancel')}
              </Button>
              <Button type="submit" variant="primary">
                {t('create')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <div className="text-sm text-slate-500 dark:text-slate-400">{t('loading')}</div>
      ) : loadError ? (
        <div className="bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-300">
          <span>{loadError}</span>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            {t('retry')}
          </Button>
        </div>
      ) : projects.length === 0 ? (
        user.role === 'viewer' ? (
          <Card className="p-6 sm:p-8 max-w-xl mx-auto space-y-2 text-center">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('viewerNoProjectsTitle')}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('viewerNoProjectsHint')}</p>
          </Card>
        ) : (
        <Card className="p-6 sm:p-8 max-w-2xl mx-auto space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{t('onboardingTitle')}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{t('onboardingSubtitle')}</p>
          </div>
          <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-lg p-4 border border-slate-200 dark:border-slate-700/80">
            <div>{t('onboardingStep1')}</div>
            <div>{t('onboardingStep2')}</div>
            <div>{t('onboardingStep3')}</div>
          </div>
          {canManage && !showCreate && (
            <Button variant="primary" onClick={() => setShowCreate(true)}>
              <Plus className="w-4 h-4" />
              <span>{t('createFirstProject')}</span>
            </Button>
          )}
        </Card>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <Card
              key={p.id}
              className="p-4 flex flex-col justify-between gap-4 hover:border-[var(--accent-border)] transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-[var(--accent-tint)] text-[var(--accent-text)] font-mono text-xs font-semibold">
                    {p.key}
                  </span>
                  <div className="flex items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        title={t('editProject')}
                        className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => openCloneModal(p)}
                          title={t('cloneProject')}
                          className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openMembersModal(p)}
                          title={t('projectAccess')}
                          className="p-1 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
                        >
                          <Users className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setConfirmTarget(p)}
                        title={t('delete')}
                        className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{p.name}</h2>
                {p.description && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{p.description}</p>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center bg-black/[0.03] dark:bg-white/[0.04] border border-black/[0.05] dark:border-white/[0.07] rounded-xl p-2">
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{p.caseCount}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{t('casesCount')}</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{p.checklistCount}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{t('checklistsCount')}</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[var(--accent-text)]">{p.activeRunCount}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{t('activeRuns')}</div>
                  </div>
                </div>

                <div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onNavigate(`/projects/${p.id}/repository`)}
                    className="w-full"
                  >
                    <FolderKanban className="w-3.5 h-3.5 shrink-0" />
                    <span className="whitespace-nowrap">{t('repository')}</span>
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmModal
        open={confirmTarget !== null}
        title={t('confirmDeleteTitle')}
        message={
          confirmTarget
            ? `${confirmTarget.key} (${confirmTarget.name}): ${t('confirmDeleteProject')}`
            : ''
        }
        confirmLabel={t('confirmDeleteBtn')}
        cancelLabel={t('cancel')}
        loading={deleting}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (confirmTarget) void handleDelete(confirmTarget.id);
        }}
      />

      <Dialog
        open={editTarget !== null}
        onOpenChange={(next) => {
          if (!next) setEditTarget(null);
        }}
        title={editTarget ? `${t('editProject')} (${editTarget.key})` : ''}
      >
        {editTarget && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            {editError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {editError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectName')} *
              </label>
              <Input
                type="text"
                required
                maxLength={120}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('projectNameHint')}</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectDesc')}
              </label>
              <Input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setEditTarget(null)}>
                {t('cancel')}
              </Button>
              <Button size="sm" type="submit" variant="primary" disabled={editSaving}>
                {editSaving ? '...' : t('save')}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog
        open={cloneTarget !== null}
        onOpenChange={(next) => {
          if (!next) setCloneTarget(null);
        }}
        title={cloneTarget ? `${t('cloneProject')} (${cloneTarget.key})` : ''}
      >
        {cloneTarget && (
          <form onSubmit={handleCloneSubmit} className="space-y-3">
            {cloneError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {cloneError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectKey')} *
              </label>
              <Input
                type="text"
                required
                maxLength={16}
                placeholder={t('projectKeyPlaceholder')}
                value={cloneKey}
                onChange={(e) => setCloneKey(e.target.value.toUpperCase())}
                className="uppercase placeholder:normal-case"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('projectKeyHint')}</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectName')} *
              </label>
              <Input
                type="text"
                required
                maxLength={120}
                value={cloneName}
                onChange={(e) => setCloneName(e.target.value)}
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('projectNameHint')}</p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {t('projectDesc')}
              </label>
              <Input
                type="text"
                value={cloneDesc}
                onChange={(e) => setCloneDesc(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setCloneTarget(null)}>
                {t('cancel')}
              </Button>
              <Button size="sm" type="submit" variant="primary" disabled={cloneSaving}>
                {cloneSaving ? '...' : t('copy')}
              </Button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog
        open={membersTarget !== null}
        onOpenChange={(next) => {
          if (!next) setMembersTarget(null);
        }}
        title={membersTarget ? `${t('projectAccessTitle')} (${membersTarget.key})` : ''}
      >
        {membersTarget && (
          <form onSubmit={handleMembersSave} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1 flex-1">
                <p className="text-xs text-slate-600 dark:text-slate-400">{t('projectAccessHint')}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('projectAccessDeptHint')}</p>
              </div>
              {(can(user.role, 'users.manage') || user.role === 'lead') && (
                <button
                  type="button"
                  onClick={() => {
                    setAddViewerMode('invite');
                    setAddViewerOpen((v) => !v);
                    setMembersError(null);
                  }}
                  className="text-xs font-medium text-[var(--accent-text)] hover:opacity-80 shrink-0 cursor-pointer"
                >
                  {t('addViewerInlineBtn')}
                </button>
              )}
            </div>

            {addViewerOpen && (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAddViewerMode('invite')}
                    className={`px-2 py-0.5 rounded cursor-pointer ${
                      addViewerMode === 'invite'
                        ? 'bg-[var(--accent)] text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {t('inviteModeTab')}
                  </button>
                  {can(user.role, 'users.manage') && (
                    <button
                      type="button"
                      onClick={() => setAddViewerMode('manual')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        addViewerMode === 'manual'
                          ? 'bg-[var(--accent)] text-white font-medium'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {t('manualModeTab')}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Input
                    uiSize="sm"
                    type="email"
                    value={newViewerEmail}
                    onChange={(e) => setNewViewerEmail(e.target.value)}
                    placeholder={t('placeholderEmail')}
                  />
                  <Input
                    uiSize="sm"
                    type="text"
                    value={newViewerName}
                    onChange={(e) => setNewViewerName(e.target.value)}
                    placeholder={t('placeholderDisplayName')}
                  />
                </div>
                {addViewerMode === 'manual' && (
                  <Input
                    uiSize="sm"
                    type="password"
                    value={newViewerPassword}
                    onChange={(e) => setNewViewerPassword(e.target.value)}
                    placeholder={t('placeholderPasswordMin8')}
                  />
                )}
                <div className="flex justify-end">
                  <Button
                    size="xs"
                    variant="primary"
                    disabled={
                      newViewerCreating ||
                      !newViewerEmail.trim() ||
                      !newViewerName.trim() ||
                      (addViewerMode === 'manual' && newViewerPassword.length < 8)
                    }
                    onClick={() => void handleCreateViewerInline()}
                  >
                    {newViewerCreating
                      ? '...'
                      : addViewerMode === 'invite'
                        ? t('sendInviteBtn')
                        : t('addUser')}
                  </Button>
                </div>
              </div>
            )}

            {newViewerInviteUrl && (
              <div className="p-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 space-y-1 text-xs">
                <div className="font-semibold text-indigo-900 dark:text-indigo-200">{t('inviteLinkCreated')}</div>
                <Input
                  uiSize="sm"
                  type="text"
                  readOnly
                  value={newViewerInviteUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="font-mono text-[11px]"
                />
              </div>
            )}

            {membersError && (
              <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs">
                {membersError}
              </div>
            )}
            {membersLoading ? (
              <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">{t('loading')}</div>
            ) : viewersList.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {t('projectAccessNoViewers')}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
                {viewersList.map((v) => {
                  const checked = selectedViewerIds.includes(v.id);
                  const memberRole =
                    selectedMemberRoles[v.id] ??
                    (v.role === 'lead' || v.role === 'tester' || v.role === 'viewer'
                      ? v.role
                      : 'viewer');
                  return (
                    <div
                      key={v.id}
                      className="flex items-center gap-2.5 p-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/60"
                    >
                      <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedViewerIds((prev) =>
                              checked ? prev.filter((x) => x !== v.id) : [...prev, v.id],
                            )
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate flex items-center gap-1.5">
                            <span>{v.displayName}</span>
                            {v.isActive === false && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 text-[10px]">
                                {t('viewerPendingBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400 truncate">{v.email}</div>
                        </div>
                      </label>
                      <select
                        aria-label={`Role for ${v.displayName}`}
                        disabled={!checked}
                        value={memberRole}
                        onChange={(e) =>
                          setSelectedMemberRoles((prev) => ({
                            ...prev,
                            [v.id]: e.target.value as 'lead' | 'tester' | 'viewer',
                          }))
                        }
                        className="h-7 px-2 rounded-lg border border-black/[0.10] dark:border-white/[0.12] bg-white/75 dark:bg-[#1C1C1E]/75 text-[11px] font-medium text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
                      >
                        <option value="lead">{tRole('lead')}</option>
                        <option value="tester">{tRole('tester')}</option>
                        <option value="viewer">{tRole('viewer')}</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setMembersTarget(null)}>
                {t('cancel')}
              </Button>
              <Button size="sm" type="submit" variant="primary" disabled={membersSaving || membersLoading}>
                {membersSaving ? '...' : t('save')}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
}
