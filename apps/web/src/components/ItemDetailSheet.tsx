import React, { useEffect, useState } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, Edit2, ExternalLink, FileText, Layers, Link2, MessageSquare, Send, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useI18n } from '../i18n';
import type { Priority, ProjectCustomField, PublicUser, Suite, TestItemAutomationHistoryEntry, TestItemComment, TestItemDetail } from '../types';
import { Button, Sheet } from './ui';
import { AutoTextarea } from './ui/Textarea';

interface ItemDetailSheetProps {
  item: TestItemDetail | null;
  suites: Suite[];
  customFields?: ProjectCustomField[];
  canWrite: boolean;
  currentUser?: PublicUser | null;
  onClose: () => void;
  onEdit: (item: TestItemDetail) => void;
  onDelete?: (item: TestItemDetail) => void;
}

const PRIORITY_BADGE: Record<Priority, string> = {
  critical: 'bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300',
  high: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  medium: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  low: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

export function ItemDetailSheet({
  item,
  suites,
  customFields,
  canWrite,
  currentUser,
  onClose,
  onEdit,
  onDelete,
}: ItemDetailSheetProps) {
  const { t, tPriority, tItemStatus, tAutomation } = useI18n();
  const [expandedHints, setExpandedHints] = useState<Set<string>>(new Set());
  const [ciHistory, setCiHistory] = useState<TestItemAutomationHistoryEntry[]>([]);
  const [comments, setComments] = useState<TestItemComment[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    if (!item?.id) {
      setCiHistory([]);
      setComments([]);
      setCommentBody('');
      return;
    }
    api
      .getItemAutomationHistory(item.id, 10)
      .then((res) => {
        if (active) setCiHistory(res.history);
      })
      .catch(() => {
        if (active) setCiHistory([]);
      });
    api
      .listItemComments(item.id)
      .then((res) => {
        if (active) setComments(res.comments);
      })
      .catch(() => {
        if (active) setComments([]);
      });
    return () => {
      active = false;
    };
  }, [item?.id]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item || !commentBody.trim()) return;
    setPostingComment(true);
    try {
      const res = await api.createItemComment(item.id, commentBody.trim());
      setComments((prev) => [...prev, res.comment]);
      setCommentBody('');
    } finally {
      setPostingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    await api.deleteItemComment(commentId);
    setComments((prev) => prev.filter((c) => c.id !== commentId));
  };

  if (!item) return null;

  const suiteTitle = item.suiteId
    ? suites.find((s) => s.id === item.suiteId)?.title ?? t('rootItems')
    : t('rootItems');

  const toggleHint = (id: string) => {
    setExpandedHints((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Sheet
      open={Boolean(item)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={item.title}
      subtitle={
        <>
          <span className="font-mono text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-500/15 px-2 py-0.5 rounded">
            {item.code}
          </span>
          <span
            className={`text-xs font-medium px-2 py-0.5 rounded ${
              item.kind === 'checklist'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {item.kind === 'checklist' ? t('kindChecklist') : t('kindCase')}
          </span>
          <span className={`text-xs font-medium px-2 py-0.5 rounded ${PRIORITY_BADGE[item.priority]}`}>
            {tPriority(item.priority)}
          </span>
        </>
      }
      headerActions={
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const url = `${window.location.origin}/projects/${item.projectId}/repository?item=${item.id}`;
              void navigator.clipboard?.writeText(url);
              setCopiedLink(true);
              setTimeout(() => setCopiedLink(false), 2000);
            }}
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Link2 className="w-3.5 h-3.5" />}
            <span>{copiedLink ? t('linkCopied') : t('copyLink')}</span>
          </Button>
          {canWrite && (
            <Button size="sm" variant="primary" onClick={() => onEdit(item)}>
              <Edit2 className="w-3.5 h-3.5" />
              <span>{t('edit')}</span>
            </Button>
          )}
        </div>
      }
      footer={
        <>
          {canWrite && onDelete && (
            <Button
              size="sm"
              variant="danger"
              className="mr-auto"
              onClick={() => onDelete(item)}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('delete')}</span>
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={onClose}>
            {t('close')}
          </Button>
          {canWrite && (
            <Button size="sm" variant="primary" onClick={() => onEdit(item)}>
              <Edit2 className="w-3.5 h-3.5" />
              <span>{t('edit')}</span>
            </Button>
          )}
        </>
      }
    >
      {/* Metadata grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
        <div>
          <div className="text-slate-400 dark:text-slate-400">{t('suite')}</div>
          <div className="font-medium text-slate-800 dark:text-slate-100 truncate">{suiteTitle}</div>
        </div>
        <div>
          <div className="text-slate-400 dark:text-slate-400">{t('status')}</div>
          <div className="font-medium text-slate-800 dark:text-slate-100">{tItemStatus(item.status)}</div>
        </div>
        <div>
          <div className="text-slate-400 dark:text-slate-400">{t('automation')}</div>
          <div className="font-medium text-slate-800 dark:text-slate-100">{tAutomation(item.automationStatus)}</div>
        </div>
      </div>

      {item.customFields && Object.keys(item.customFields).length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
          {Object.entries(item.customFields).map(([k, v]) => {
            const def = customFields?.find((f) => f.fieldKey === k);
            const label = def?.name ?? k;
            return (
              <div key={k} className="min-w-0">
                <div className="text-slate-400 dark:text-slate-400 truncate">{label}</div>
                {typeof v === 'string' && /^https?:\/\//i.test(v) ? (
                  <a
                    href={v}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline truncate block"
                  >
                    {v}
                  </a>
                ) : (
                  <div className="font-medium text-slate-800 dark:text-slate-100 truncate">
                    {typeof v === 'boolean' ? (v ? '✓' : '—') : v}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {item.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {item.tags.map((tag) => (
            <span
              key={tag}
              className="text-xs px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {item.description && (
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('importField_description')}
          </div>
          <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap bg-slate-50/70 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
            {item.description}
          </div>
        </div>
      )}

      {item.preconditions && (
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('preconditions')}
          </div>
          <div className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap bg-slate-50/70 dark:bg-slate-800/50 p-3 rounded-xl border border-slate-200 dark:border-slate-700">
            {item.preconditions}
          </div>
        </div>
      )}

      {item.kind === 'case' && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('steps')} ({item.steps.length})
          </div>
          {item.steps.length === 0 ? (
            <div className="text-xs text-slate-400 dark:text-slate-500">—</div>
          ) : (
            <div className="space-y-2">
              {item.steps.map((step, idx) => (
                <div
                  key={step.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-sm space-y-1"
                >
                  {step.sharedStepId && step.sharedStepSteps ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {idx + 1}. {t('sharedStepBadge')}: {step.sharedStepTitle ?? step.action}
                        </span>
                      </div>
                      <ol className="list-decimal list-inside pl-2 space-y-1 text-xs text-slate-700 dark:text-slate-200">
                        {step.sharedStepSteps.map((sub, sIdx) => (
                          <li key={sIdx}>
                            <span>{sub.action}</span>
                            {sub.expectedResult && (
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}→ {sub.expectedResult}
                              </span>
                            )}
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : (
                    <>
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {idx + 1}. {step.action}
                      </div>
                      {step.expectedResult && (
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          → {step.expectedResult}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {item.kind === 'checklist' && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('checklistItems')} ({item.checklistItems.length})
          </div>
          {item.checklistItems.length === 0 ? (
            <div className="text-xs text-slate-400 dark:text-slate-500">—</div>
          ) : (
            <div className="space-y-1.5">
              {item.checklistItems.map((ci) => {
                const hasHint = Boolean(ci.expectedHint && ci.expectedHint.trim().length > 0);
                const isOpen = expandedHints.has(ci.id);
                return (
                  <div
                    key={ci.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 text-sm">
                        {ci.section && (
                          <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 uppercase mr-1.5">
                            [{ci.section}]
                          </span>
                        )}
                        <span className="font-medium text-slate-900 dark:text-slate-100">{ci.title}</span>
                      </div>
                      {hasHint && (
                        <button
                          type="button"
                          onClick={() => toggleHint(ci.id)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                        >
                          {isOpen ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                          <span>{isOpen ? t('detailsHide') : t('detailsShow')}</span>
                        </button>
                      )}
                    </div>
                    {hasHint && isOpen && (
                      <div className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700 whitespace-pre-wrap">
                        {ci.expectedHint}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {item.attachments && item.attachments.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('attachments')} ({item.attachments.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {item.attachments.map((att) => (
              <a
                key={att.id}
                href={att.url}
                target="_blank"
                rel="noreferrer"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 hover:border-indigo-300 dark:hover:border-indigo-500/60"
              >
                {att.mimeType.startsWith('image/') ? (
                  <img
                    src={att.url}
                    alt={att.fileName}
                    className="w-9 h-9 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-white dark:bg-slate-900"
                  />
                ) : (
                  <FileText className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" />
                )}
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">{att.fileName}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {ciHistory.length > 0 && (
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Bot className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
            <span>{t('itemCiHistoryTitle')} ({ciHistory.length})</span>
          </div>
          <div className="space-y-1.5">
            {ciHistory.map((h) => (
              <div
                key={h.resultId}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                        h.status === 'passed'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                          : h.status === 'flaky'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : h.status === 'skipped'
                              ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                      }`}
                    >
                      {h.status}
                    </span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{h.runTitle}</span>
                    {h.branch && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{h.branch}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                    <span>
                      {h.durationMs >= 1000
                        ? `${(h.durationMs / 1000).toFixed(2)}s`
                        : `${h.durationMs}ms`}
                    </span>
                    {h.buildUrl && (
                      <a
                        href={h.buildUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={h.buildUrl}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 font-medium hover:bg-indigo-100 dark:hover:bg-indigo-500/20 transition-colors"
                      >
                        <span>CI</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
                {h.errorMessage && (
                  <div className="text-[11px] text-rose-700 dark:text-rose-300 font-mono truncate">
                    {h.errorMessage}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Comments thread */}
      <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          <MessageSquare className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          <span>{t('commentsTitle')} ({comments.length})</span>
        </div>

        {comments.length === 0 ? (
          <div className="text-xs text-slate-400 dark:text-slate-500">{t('commentsEmpty')}</div>
        ) : (
          <div className="space-y-2">
            {comments.map((c) => {
              const canDelete =
                currentUser &&
                (c.authorId === currentUser.id ||
                  currentUser.role === 'admin' ||
                  currentUser.role === 'lead');
              return (
                <div
                  key={c.id}
                  className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {c.authorName}
                    </span>
                    <div className="flex items-center gap-2 text-slate-400 dark:text-slate-500">
                      <span>{new Date(c.createdAt).toLocaleString()}</span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteComment(c.id)}
                          title={t('commentsDeleteBtn')}
                          className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                    {c.body}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {canWrite && (
          <form onSubmit={handleAddComment} className="space-y-2">
            <AutoTextarea
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder={t('commentsPlaceholder')}
              rows={2}
            />
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={postingComment || !commentBody.trim()}
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t('commentsAddBtn')}</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </Sheet>
  );
}
