import React, { useEffect, useState } from 'react';
import { Copy, FolderKanban, Pencil, Play, Plus, Trash2, Users, X } from 'lucide-react';
import { api } from '../api';
import { ConfirmModal } from '../components/ConfirmModal';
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
  const { t, formatError } = useI18n();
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
      setError(kErr);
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
      setViewersList(res.viewers);
      setSelectedViewerIds(res.memberIds);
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
      await api.updateProjectMembers(membersTarget.id, selectedViewerIds);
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
        <h1 className="text-xl font-bold text-slate-900">{t('projects')}</h1>
        {canManage && !showCreate && projects.length > 0 && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('newProject')}</span>
          </button>
        )}
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3.5 shadow-sm"
        >
          <h2 className="text-sm font-semibold text-slate-900">{t('newProject')}</h2>
          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {error}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectKey')} *
              </label>
              <input
                type="text"
                required
                placeholder={t('projectKeyPlaceholder')}
                value={key}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setKey(next);
                  if (keyError) setKeyError(validateProjectKey(next));
                }}
                className={`w-full px-3 py-2 rounded-lg border text-sm uppercase placeholder:normal-case focus:outline-none focus:ring-2 ${
                  keyError
                    ? 'border-rose-400 focus:ring-rose-500 bg-rose-50/40'
                    : 'border-slate-300 focus:ring-indigo-500'
                }`}
              />
              {keyError ? (
                <p className="text-[11px] text-rose-600 font-medium mt-1">{keyError}</p>
              ) : (
                <p className="text-[11px] text-slate-500 mt-1">{t('projectKeyHint')}</p>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {t('projectName')} *
              </label>
              <input
                type="text"
                required
                placeholder={t('projectNamePlaceholder')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              {t('projectDesc')}
            </label>
            <input
              type="text"
              placeholder={t('projectDescPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              {t('create')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">{t('loading')}</div>
      ) : loadError ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-rose-800">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-xs font-medium text-rose-800 hover:bg-rose-100 cursor-pointer"
          >
            {t('retry')}
          </button>
        </div>
      ) : projects.length === 0 ? (
        user.role === 'viewer' ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 max-w-xl mx-auto space-y-2 text-center">
            <h2 className="text-lg font-bold text-slate-900">{t('viewerNoProjectsTitle')}</h2>
            <p className="text-sm text-slate-600">{t('viewerNoProjectsHint')}</p>
          </div>
        ) : (
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 max-w-2xl mx-auto space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">{t('onboardingTitle')}</h2>
            <p className="text-sm text-slate-600">{t('onboardingSubtitle')}</p>
          </div>
          <div className="space-y-2 text-sm text-slate-700 bg-slate-50 rounded-lg p-4 border border-slate-200">
            <div>{t('onboardingStep1')}</div>
            <div>{t('onboardingStep2')}</div>
            <div>{t('onboardingStep3')}</div>
          </div>
          {canManage && !showCreate && (
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('createFirstProject')}</span>
            </button>
          )}
        </div>
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p) => (
            <div
              key={p.id}
              className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col justify-between gap-4 hover:border-indigo-300 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-mono text-xs font-semibold">
                    {p.key}
                  </span>
                  <div className="flex items-center gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        title={t('editProject')}
                        className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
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
                          className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void openMembersModal(p)}
                          title={t('projectAccess')}
                          className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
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
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <h2 className="text-base font-semibold text-slate-900">{p.name}</h2>
                {p.description && (
                  <p className="text-xs text-slate-500 line-clamp-2">{p.description}</p>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 rounded-lg p-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{p.caseCount}</div>
                    <div className="text-[11px] text-slate-500">{t('casesCount')}</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{p.checklistCount}</div>
                    <div className="text-[11px] text-slate-500">{t('checklistsCount')}</div>
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-indigo-600">{p.activeRunCount}</div>
                    <div className="text-[11px] text-slate-500">{t('activeRuns')}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate(`/projects/${p.id}/repository`)}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 cursor-pointer"
                  >
                    <FolderKanban className="w-3.5 h-3.5" />
                    <span>{t('repository')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate(`/projects/${p.id}/runs`)}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{t('testRuns')}</span>
                  </button>
                </div>
              </div>
            </div>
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

      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {t('editProject')} ({editTarget.key})
              </h2>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-5 space-y-3">
              {editError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {editError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('projectName')} *
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('projectDesc')}
                </label>
                <input
                  type="text"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {editSaving ? '...' : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cloneTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {t('cloneProject')} ({cloneTarget.key})
              </h2>
              <button
                type="button"
                onClick={() => setCloneTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCloneSubmit} className="p-5 space-y-3">
              {cloneError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {cloneError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('projectKey')} *
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('projectKeyPlaceholder')}
                  value={cloneKey}
                  onChange={(e) => setCloneKey(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm uppercase placeholder:normal-case"
                />
                <p className="text-[11px] text-slate-500 mt-1">{t('projectKeyHint')}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('projectName')} *
                </label>
                <input
                  type="text"
                  required
                  value={cloneName}
                  onChange={(e) => setCloneName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t('projectDesc')}
                </label>
                <input
                  type="text"
                  value={cloneDesc}
                  onChange={(e) => setCloneDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCloneTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={cloneSaving}
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {cloneSaving ? '...' : t('copy')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {membersTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3">
          <div className="bg-white rounded-xl shadow-xl border border-slate-200 w-full max-w-md">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {t('projectAccessTitle')} ({membersTarget.key})
              </h2>
              <button
                type="button"
                onClick={() => setMembersTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleMembersSave} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-600 flex-1">{t('projectAccessHint')}</p>
                {can(user.role, 'users.manage') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAddViewerOpen((v) => !v);
                      setMembersError(null);
                    }}
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 shrink-0 cursor-pointer"
                  >
                    {t('addViewerInlineBtn')}
                  </button>
                )}
              </div>

              {addViewerOpen && (
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
                  <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAddViewerMode('invite')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        addViewerMode === 'invite'
                          ? 'bg-indigo-600 text-white font-medium'
                          : 'text-slate-600'
                      }`}
                    >
                      {t('inviteModeTab')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddViewerMode('manual')}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        addViewerMode === 'manual'
                          ? 'bg-indigo-600 text-white font-medium'
                          : 'text-slate-600'
                      }`}
                    >
                      {t('manualModeTab')}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="email"
                      value={newViewerEmail}
                      onChange={(e) => setNewViewerEmail(e.target.value)}
                      placeholder={t('placeholderEmail')}
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={newViewerName}
                      onChange={(e) => setNewViewerName(e.target.value)}
                      placeholder={t('placeholderDisplayName')}
                      className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  </div>
                  {addViewerMode === 'manual' && (
                    <input
                      type="password"
                      value={newViewerPassword}
                      onChange={(e) => setNewViewerPassword(e.target.value)}
                      placeholder={t('placeholderPasswordMin8')}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 bg-white text-xs"
                    />
                  )}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={
                        newViewerCreating ||
                        !newViewerEmail.trim() ||
                        !newViewerName.trim() ||
                        (addViewerMode === 'manual' && newViewerPassword.length < 8)
                      }
                      onClick={() => void handleCreateViewerInline()}
                      className="px-3 py-1.5 rounded bg-indigo-600 text-white font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                    >
                      {newViewerCreating
                        ? '...'
                        : addViewerMode === 'invite'
                          ? t('sendInviteBtn')
                          : t('addUser')}
                    </button>
                  </div>
                </div>
              )}

              {newViewerInviteUrl && (
                <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 space-y-1 text-xs">
                  <div className="font-semibold text-indigo-900">{t('inviteLinkCreated')}</div>
                  <input
                    type="text"
                    readOnly
                    value={newViewerInviteUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="w-full px-2 py-1 rounded border border-indigo-200 bg-white font-mono text-[11px]"
                  />
                </div>
              )}

              {membersError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                  {membersError}
                </div>
              )}
              {membersLoading ? (
                <div className="py-4 text-center text-xs text-slate-500">{t('loading')}</div>
              ) : viewersList.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-500">
                  {t('projectAccessNoViewers')}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {viewersList.map((v) => {
                    const checked = selectedViewerIds.includes(v.id);
                    return (
                      <label
                        key={v.id}
                        className="flex items-center gap-2.5 p-2.5 text-xs hover:bg-slate-50 cursor-pointer"
                      >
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
                          <div className="font-medium text-slate-900 truncate flex items-center gap-1.5">
                            <span>{v.displayName}</span>
                            {v.isActive === false && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                {t('viewerPendingBadge')}
                              </span>
                            )}
                          </div>
                          <div className="text-slate-500 truncate">{v.email}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setMembersTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {t('cancel')}
                </button>
                <button
                  type="submit"
                  disabled={membersSaving || membersLoading}
                  className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {membersSaving ? '...' : t('save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
