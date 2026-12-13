import type {
  Attachment,
  AuditEvent,
  AuthMeResponse,
  AuthProvidersResponse,
  CsvImportSummary,
  CsvPreviewResponse,
  GlobalRunSummary,
  HealthResponse,
  IssueLink,
  IssueProvider,
  Permission,
  Project,
  ProjectIntegration,
  ProjectMemberOption,
  PublicUser,
  RemoteIssueSummary,
  RemoteTrackerFieldMeta,
  RunItem,
  RunItemStatus,
  RunStats,
  SubItemResult,
  Suite,
  TabularImportOptions,
  TestItemDetail,
  TestItemKind,
  TestItemSummary,
  TestRun,
  TrackerCustomFieldInput,
  UserRole,
} from './types';

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly fieldErrors?: Record<string, string[]>,
    public readonly rawDetails?: Record<string, unknown>,
  ) {
    super(message);
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body) {
    headers['Content-Type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...headers,
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR');
  }

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let parsedFieldErrors: Record<string, string[]> | undefined;
    let rawDetails: Record<string, unknown> | undefined;
    try {
      const data = (await res.json()) as {
        error?: string;
        details?: Record<string, unknown> & {
          fieldErrors?: Record<string, string[] | undefined>;
          formErrors?: string[];
        };
      };
      if (data.details && typeof data.details === 'object') {
        const extraKeys = Object.keys(data.details).filter(
          (k) => k !== 'fieldErrors' && k !== 'formErrors',
        );
        if (extraKeys.length > 0) {
          rawDetails = data.details;
        }
      }
      if (data.error) {
        msg = data.error;
        const fieldErrors = data.details?.fieldErrors;
        if (fieldErrors) {
          const clean: Record<string, string[]> = {};
          const parts: string[] = [];
          for (const [field, errs] of Object.entries(fieldErrors)) {
            if (Array.isArray(errs) && errs.length > 0) {
              clean[field] = errs;
              parts.push(`${field}: ${errs.join(', ')}`);
            }
          }
          if (Object.keys(clean).length > 0) {
            parsedFieldErrors = clean;
          }
          if (parts.length > 0) {
            msg = `${msg} (${parts.join('; ')})`;
          }
        }
        if (data.details?.formErrors && data.details.formErrors.length > 0) {
          msg = `${msg} (${data.details.formErrors.join('; ')})`;
        }
      }
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, msg, parsedFieldErrors, rawDetails);
  }

  return (await res.json()) as T;
}

function buildExportUrl(
  projectId: string,
  format: 'csv' | 'json' | 'markdown' | 'xlsx',
  suiteId?: string,
  filters?: { kind?: string; priority?: string; tag?: string; q?: string },
): string {
  const qs = new URLSearchParams();
  if (suiteId && suiteId !== 'all') qs.set('suiteId', suiteId);
  if (filters?.kind) qs.set('kind', filters.kind);
  if (filters?.priority) qs.set('priority', filters.priority);
  if (filters?.tag) qs.set('tag', filters.tag);
  if (filters?.q) qs.set('q', filters.q);
  const query = qs.toString();
  return `/api/v1/projects/${projectId}/export/${format}${query ? `?${query}` : ''}`;
}

export const api = {
  getHealth: () => apiFetch<HealthResponse>('/api/v1/health'),
  getAuthMe: () => apiFetch<AuthMeResponse>('/api/v1/auth/me'),
  authProviders: () => apiFetch<AuthProvidersResponse>('/api/v1/auth/providers'),
  ldapLogin: (payload: { username: string; password: string }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/auth/ldap/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setupAdmin: (payload: { email: string; password: string; displayName: string }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  inspectAuthToken: (token: string, purpose: 'invite' | 'password_reset') =>
    apiFetch<{ valid: boolean; email?: string; displayName?: string }>(
      `/api/v1/auth/token-info?token=${encodeURIComponent(token)}&purpose=${encodeURIComponent(purpose)}`,
    ),
  activateAccount: (payload: { token: string; password: string }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/auth/activate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  forgotPassword: (payload: { email: string }) =>
    apiFetch<{ ok: boolean; smtpConfigured: boolean }>('/api/v1/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resetPassword: (payload: { token: string; password: string }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiFetch<{ ok: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listUsers: () => apiFetch<{ users: PublicUser[]; smtpConfigured?: boolean }>('/api/v1/users'),
  inviteUser: (payload: { email: string; displayName: string; role: UserRole }) =>
    apiFetch<{
      user: PublicUser;
      inviteUrl: string;
      expiresAt: string;
      emailSent: boolean;
      emailError?: string;
    }>('/api/v1/users/invite', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  resendUserInvite: (id: string) =>
    apiFetch<{
      inviteUrl: string;
      expiresAt: string;
      emailSent: boolean;
      emailError?: string;
    }>(`/api/v1/users/${id}/resend-invite`, { method: 'POST' }),
  createUserResetLink: (id: string) =>
    apiFetch<{
      resetUrl: string;
      expiresAt: string;
      emailSent: boolean;
      emailError?: string;
    }>(`/api/v1/users/${id}/reset-link`, { method: 'POST' }),
  createUser: (payload: {
    email: string;
    password: string;
    displayName: string;
    role: UserRole;
  }) =>
    apiFetch<{ user: PublicUser }>('/api/v1/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateUser: (
    id: string,
    payload: { displayName?: string; role?: UserRole; isActive?: boolean; password?: string },
  ) =>
    apiFetch<{ user: PublicUser }>(`/api/v1/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  listAudit: (limit = 50) => apiFetch<{ events: AuditEvent[] }>(`/api/v1/audit?limit=${limit}`),
  getRbacRoles: () =>
    apiFetch<{ roles: Record<UserRole, Permission[]>; allPermissions: Permission[] }>(
      '/api/v1/rbac/roles',
    ),
  updateRolePermissions: (role: UserRole, permissions: Permission[]) =>
    apiFetch<{ role: UserRole; permissions: Permission[]; roles: Record<UserRole, Permission[]> }>(
      `/api/v1/rbac/roles/${role}/permissions`,
      {
        method: 'PUT',
        body: JSON.stringify({ permissions }),
      },
    ),
  updateUserPermissions: (userId: string, payload: { allow: Permission[]; deny: Permission[] }) =>
    apiFetch<{ user: PublicUser }>(`/api/v1/users/${userId}/permissions`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  listProjects: () => apiFetch<{ projects: Project[] }>('/api/v1/projects'),
  getProject: (id: string) => apiFetch<{ project: Project }>(`/api/v1/projects/${id}`),
  createProject: (payload: { key: string; name: string; description?: string | null }) =>
    apiFetch<{ project: Project }>('/api/v1/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateProject: (id: string, payload: { name?: string; description?: string | null }) =>
    apiFetch<{ project: Project }>(`/api/v1/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  copyProject: (id: string, payload: { key: string; name: string; description?: string | null }) =>
    apiFetch<{ project: Project }>(`/api/v1/projects/${id}/copy`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getProjectMembers: (id: string) =>
    apiFetch<{
      memberIds: string[];
      members?: { userId: string; role: 'lead' | 'tester' | 'viewer' }[];
      users?: ProjectMemberOption[];
      viewers: ProjectMemberOption[];
    }>(`/api/v1/projects/${id}/members`),
  updateProjectMembers: (
    id: string,
    payload:
      | string[]
      | { userIds?: string[]; members?: { userId: string; role: 'lead' | 'tester' | 'viewer' }[] },
  ) =>
    apiFetch<{ memberIds: string[] }>(`/api/v1/projects/${id}/members`, {
      method: 'PUT',
      body: JSON.stringify(Array.isArray(payload) ? { userIds: payload } : payload),
    }),
  deleteProject: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${id}`, { method: 'DELETE' }),

  listSuites: (projectId: string) =>
    apiFetch<{ suites: Suite[] }>(`/api/v1/projects/${projectId}/suites`),
  createSuite: (
    projectId: string,
    payload: { parentId?: string | null; title: string; description?: string | null },
  ) =>
    apiFetch<{ suite: Suite }>(`/api/v1/projects/${projectId}/suites`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateSuite: (suiteId: string, payload: { title?: string; parentId?: string | null }) =>
    apiFetch<{ suite: Suite }>(`/api/v1/suites/${suiteId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  copySuite: (suiteId: string, payload: { title?: string } = {}) =>
    apiFetch<{ suite: Suite; copiedSuiteCount: number; copiedItemCount: number }>(
      `/api/v1/suites/${suiteId}/copy`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  deleteSuite: (suiteId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/suites/${suiteId}`, { method: 'DELETE' }),

  listTags: (projectId: string) =>
    apiFetch<{ tags: { id: string; name: string }[] }>(`/api/v1/projects/${projectId}/tags`),
  listItems: (
    projectId: string,
    params: {
      suiteId?: string;
      kind?: string;
      priority?: string;
      tag?: string;
      q?: string;
      cfKey?: string;
      cfValue?: string;
      deleted?: boolean;
    },
  ) => {
    const qs = new URLSearchParams();
    if (params.suiteId) qs.set('suiteId', params.suiteId);
    if (params.kind) qs.set('kind', params.kind);
    if (params.priority) qs.set('priority', params.priority);
    if (params.tag) qs.set('tag', params.tag);
    if (params.q) qs.set('q', params.q);
    if (params.cfKey && params.cfValue) {
      qs.set('cfKey', params.cfKey);
      qs.set('cfValue', params.cfValue);
    }
    if (params.deleted) qs.set('deleted', 'true');
    qs.set('limit', '200');
    return apiFetch<{ items: TestItemSummary[]; total: number }>(
      `/api/v1/projects/${projectId}/items?${qs.toString()}`,
    );
  },
  getItem: (itemId: string) => apiFetch<{ item: TestItemDetail }>(`/api/v1/items/${itemId}`),
  createItem: (
    projectId: string,
    payload: {
      suiteId?: string | null;
      kind: TestItemKind;
      title: string;
      description?: string | null;
      preconditions?: string | null;
      priority?: string;
      status?: string;
      automationStatus?: string;
      tags?: string[];
      steps?: { action: string; expectedResult: string; sharedStepId?: string | null }[];
      checklistItems?: { section?: string | null; title: string; expectedHint?: string | null }[];
      customFields?: Record<string, string | boolean | null>;
    },
  ) =>
    apiFetch<{ item: TestItemDetail }>(`/api/v1/projects/${projectId}/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateItem: (
    itemId: string,
    payload: {
      suiteId?: string | null;
      title?: string;
      description?: string | null;
      preconditions?: string | null;
      priority?: string;
      status?: string;
      automationStatus?: string;
      tags?: string[];
      steps?: { action: string; expectedResult: string; sharedStepId?: string | null }[];
      checklistItems?: { section?: string | null; title: string; expectedHint?: string | null }[];
      customFields?: Record<string, string | boolean | null>;
    },
  ) =>
    apiFetch<{ item: TestItemDetail }>(`/api/v1/items/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  copyItem: (itemId: string) =>
    apiFetch<{ item: TestItemDetail }>(`/api/v1/items/${itemId}/copy`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  trashItem: (itemId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/items/${itemId}`, { method: 'DELETE' }),
  restoreItem: (itemId: string) =>
    apiFetch<{ item: TestItemDetail }>(`/api/v1/items/${itemId}/restore`, { method: 'POST' }),
  purgeItem: (itemId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/items/${itemId}/purge`, { method: 'DELETE' }),
  listItemRevisions: (itemId: string) =>
    apiFetch<{ revisions: import('./types').TestItemRevision[] }>(`/api/v1/items/${itemId}/revisions`),
  restoreItemRevision: (itemId: string, revisionId: string) =>
    apiFetch<{ item: TestItemDetail; restoredFromVersion: number; newVersion: number }>(
      `/api/v1/items/${itemId}/revisions/${revisionId}/restore`,
      { method: 'POST', body: JSON.stringify({}) },
    ),

  exportCsvUrl: (
    projectId: string,
    suiteId?: string,
    filters?: { kind?: string; priority?: string; tag?: string; q?: string },
  ) => buildExportUrl(projectId, 'csv', suiteId, filters),
  exportJsonUrl: (
    projectId: string,
    suiteId?: string,
    filters?: { kind?: string; priority?: string; tag?: string; q?: string },
  ) => buildExportUrl(projectId, 'json', suiteId, filters),
  exportMarkdownUrl: (
    projectId: string,
    suiteId?: string,
    filters?: { kind?: string; priority?: string; tag?: string; q?: string },
  ) => buildExportUrl(projectId, 'markdown', suiteId, filters),
  exportXlsxUrl: (
    projectId: string,
    suiteId?: string,
    filters?: { kind?: string; priority?: string; tag?: string; q?: string },
  ) => buildExportUrl(projectId, 'xlsx', suiteId, filters),
  previewMarkdown: (projectId: string, markdownText: string) =>
    apiFetch<{
      items: import('./types').EditableImportItem[];
      totalParsedCount: number;
      warnings: string[];
    }>(`/api/v1/projects/${projectId}/import/markdown/preview`, {
      method: 'POST',
      body: JSON.stringify({ markdownText }),
    }),
  importMarkdown: (
    projectId: string,
    payload: {
      mode: 'create' | 'upsert';
      markdownText?: string;
      items?: import('./types').EditableImportItem[];
    },
  ) =>
    apiFetch<CsvImportSummary>(`/api/v1/projects/${projectId}/import/markdown`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  reorderSuite: (
    projectId: string,
    payload: { suiteId: string; targetParentId: string | null; position: number },
  ) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${projectId}/suites/reorder`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  importJson: (projectId: string, bundle: unknown, mode: 'create' | 'upsert') =>
    apiFetch<CsvImportSummary>(`/api/v1/projects/${projectId}/import/json`, {
      method: 'POST',
      body: JSON.stringify({ mode, bundle }),
    }),
  previewXlsx: (projectId: string, dataBase64: string, options?: TabularImportOptions) =>
    apiFetch<CsvPreviewResponse>(`/api/v1/projects/${projectId}/import/xlsx/preview`, {
      method: 'POST',
      body: JSON.stringify({ dataBase64, ...options }),
    }),
  importXlsx: (
    projectId: string,
    dataBase64: string,
    mode: 'create' | 'upsert',
    options?: TabularImportOptions,
  ) =>
    apiFetch<CsvImportSummary>(`/api/v1/projects/${projectId}/import/xlsx`, {
      method: 'POST',
      body: JSON.stringify({ mode, dataBase64, ...options }),
    }),
  runReportHtmlUrl: (runId: string) => `/api/v1/runs/${runId}/report/html`,
  previewCsv: (projectId: string, csvText: string, options?: TabularImportOptions) =>
    apiFetch<CsvPreviewResponse>(`/api/v1/projects/${projectId}/import/csv/preview`, {
      method: 'POST',
      body: JSON.stringify({ csvText, ...options }),
    }),
  importCsv: (
    projectId: string,
    csvText: string,
    mode: 'create' | 'upsert',
    options?: TabularImportOptions,
  ) =>
    apiFetch<CsvImportSummary>(`/api/v1/projects/${projectId}/import/csv`, {
      method: 'POST',
      body: JSON.stringify({ csvText, mode, ...options }),
    }),

  listAllRuns: (filters?: { projectId?: string; status?: 'open' | 'closed' | ''; q?: string }) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.q) params.set('q', filters.q);
    const qs = params.toString();
    return apiFetch<{ runs: GlobalRunSummary[] }>(`/api/v1/runs${qs ? `?${qs}` : ''}`);
  },
  createCrossProjectRun: (payload: {
    title: string;
    description?: string | null;
    environment?: string | null;
    projectIds: string[];
    itemIds?: string[];
  }) =>
    apiFetch<{ run: TestRun; items: RunItem[] }>('/api/v1/runs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listRuns: (projectId: string) =>
    apiFetch<{ runs: TestRun[] }>(`/api/v1/projects/${projectId}/runs`),
  createRun: (
    projectId: string,
    payload: {
      title: string;
      environment?: string | null;
      planId?: string | null;
      suiteIds?: string[];
      itemIds?: string[];
      includeAllActive?: boolean;
    },
  ) =>
    apiFetch<{ run: TestRun; items: RunItem[] }>(`/api/v1/projects/${projectId}/runs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRun: (runId: string) => apiFetch<{ run: TestRun; items: RunItem[] }>(`/api/v1/runs/${runId}`),
  updateRun: (
    runId: string,
    payload: { status?: 'open' | 'closed'; title?: string; planId?: string | null },
  ) =>
    apiFetch<{ run: TestRun; items: RunItem[] }>(`/api/v1/runs/${runId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteRun: (runId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/runs/${runId}`, { method: 'DELETE' }),
  listTestPlans: (projectId: string) =>
    apiFetch<{ plans: import('./types').TestPlanSummary[] }>(`/api/v1/projects/${projectId}/plans`),
  createTestPlan: (
    projectId: string,
    payload: { title: string; description?: string | null; dueDate?: string | null },
  ) =>
    apiFetch<{ plan: import('./types').TestPlanSummary }>(`/api/v1/projects/${projectId}/plans`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTestPlan: (
    planId: string,
    payload: {
      title?: string;
      description?: string | null;
      status?: 'active' | 'completed';
      dueDate?: string | null;
    },
  ) =>
    apiFetch<{ plan: import('./types').TestPlanSummary }>(`/api/v1/plans/${planId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTestPlan: (planId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/plans/${planId}`, { method: 'DELETE' }),
  compareRuns: (projectId: string, baseRunId: string, targetRunId: string) =>
    apiFetch<import('./types').RunComparisonResponse>(
      `/api/v1/projects/${projectId}/runs/compare?baseRunId=${encodeURIComponent(baseRunId)}&targetRunId=${encodeURIComponent(targetRunId)}`,
    ),
  updateRunItem: (
    runItemId: string,
    payload: {
      status?: RunItemStatus;
      itemResults?: SubItemResult[];
      subItemPatch?: SubItemResult;
      actualResult?: string | null;
      comment?: string | null;
      assignedTo?: string | null;
    },
  ) =>
    apiFetch<{ runItem: RunItem; stats: RunStats }>(`/api/v1/run-items/${runItemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  uploadRunItemAttachment: (
    runItemId: string,
    payload: { fileName: string; mimeType: string; dataBase64: string },
  ) =>
    apiFetch<{ attachment: Attachment }>(
      `/api/v1/run-items/${runItemId}/attachments`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  uploadItemAttachment: (
    itemId: string,
    payload: { fileName: string; mimeType: string; dataBase64: string },
  ) =>
    apiFetch<{ attachment: Attachment }>(`/api/v1/items/${itemId}/attachments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAttachment: (attachmentId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/attachments/${attachmentId}`, {
      method: 'DELETE',
    }),
  addRunItemIssue: (
    runItemId: string,
    payload: { provider: IssueProvider; externalKey: string; externalUrl?: string | null },
  ) =>
    apiFetch<{ issueLink: IssueLink }>(`/api/v1/run-items/${runItemId}/issues`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteIssueLink: (issueLinkId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/issues/${issueLinkId}`, { method: 'DELETE' }),
  syncIssueLink: (issueLinkId: string) =>
    apiFetch<{ issueLink: IssueLink }>(`/api/v1/issues/${issueLinkId}/sync`, {
      method: 'POST',
    }),
  getIntegrationFields: (integrationId: string) =>
    apiFetch<{ fields: RemoteTrackerFieldMeta[] }>(
      `/api/v1/integrations/${integrationId}/fields`,
    ),
  createRemoteBug: (
    runItemId: string,
    payload: {
      integrationId?: string;
      projectKey?: string;
      title: string;
      description: string;
      issueType?: string;
      customFields?: TrackerCustomFieldInput[];
    },
  ) =>
    apiFetch<{ issueLink: IssueLink }>(`/api/v1/run-items/${runItemId}/issues/create`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  searchRemoteIssues: (
    projectId: string,
    payload: { integrationId: string; query: string; limit?: number },
  ) =>
    apiFetch<{ issues: RemoteIssueSummary[] }>(
      `/api/v1/projects/${projectId}/integrations/search-issues`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  createRetestRun: (
    projectId: string,
    payload: {
      title: string;
      environment?: string | null;
      integrationId: string;
      issueKeys: string[];
    },
  ) =>
    apiFetch<{ run: TestRun; items: RunItem[] }>(
      `/api/v1/projects/${projectId}/runs/from-tracker`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateRemoteIssueStatus: (
    issueLinkId: string,
    payload: { status: string; comment?: string },
  ) =>
    apiFetch<{ issueLink: IssueLink }>(`/api/v1/issues/${issueLinkId}/status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listIntegrations: (projectId: string) =>
    apiFetch<{ integrations: ProjectIntegration[] }>(
      `/api/v1/projects/${projectId}/integrations`,
    ),
  createIntegration: (
    projectId: string,
    payload: {
      provider: 'youtrack' | 'jira';
      name: string;
      baseUrl: string;
      authType: 'bearer' | 'basic';
      credentials: string;
      defaultProjectKey: string;
    },
  ) =>
    apiFetch<{ integration: ProjectIntegration }>(
      `/api/v1/projects/${projectId}/integrations`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  testIntegration: (integrationId: string) =>
    apiFetch<{ ok: boolean; message?: string }>(
      `/api/v1/integrations/${integrationId}/test`,
      { method: 'POST' },
    ),
  updateIntegration: (
    integrationId: string,
    payload: {
      name?: string;
      baseUrl?: string;
      authType?: 'bearer' | 'basic';
      credentials?: string;
      defaultProjectKey?: string;
      isEnabled?: boolean;
    },
  ) =>
    apiFetch<{ integration: ProjectIntegration }>(
      `/api/v1/integrations/${integrationId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  deleteIntegration: (integrationId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/integrations/${integrationId}`, {
      method: 'DELETE',
    }),

  bulkItemsAction: (
    projectId: string,
    payload: {
      itemIds: string[];
      action: 'move' | 'set_priority' | 'add_tags' | 'trash';
      suiteId?: string | null;
      priority?: 'critical' | 'high' | 'medium' | 'low';
      tags?: string[];
    },
  ) =>
    apiFetch<{ affected: number }>(`/api/v1/projects/${projectId}/items/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  rerunFailed: (
    runId: string,
    payload?: {
      title?: string;
      environment?: string | null;
      statuses?: ('failed' | 'blocked' | 'skipped' | 'untested')[];
    },
  ) =>
    apiFetch<{ run: TestRun; items: RunItem[] }>(`/api/v1/runs/${runId}/rerun`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),

  backupDownloadUrl: () => '/api/v1/admin/backup',

  listApiTokens: (projectId: string) =>
    apiFetch<{ tokens: import('./types').ProjectApiTokenSummary[] }>(
      `/api/v1/projects/${projectId}/api-tokens`,
    ),
  createApiToken: (projectId: string, payload: { name: string; expiresInDays?: number }) =>
    apiFetch<{
      token: import('./types').ProjectApiTokenSummary;
      plainTextToken: string;
    }>(`/api/v1/projects/${projectId}/api-tokens`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeApiToken: (projectId: string, tokenId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${projectId}/api-tokens/${tokenId}`, {
      method: 'DELETE',
    }),
  listAutomationRuns: (
    projectId: string,
    filters?: { branch?: string; status?: string; ciProvider?: string; limit?: number },
  ) => {
    const qs = new URLSearchParams();
    if (filters?.branch) qs.set('branch', filters.branch);
    if (filters?.status) qs.set('status', filters.status);
    if (filters?.ciProvider) qs.set('ciProvider', filters.ciProvider);
    if (filters?.limit) qs.set('limit', String(filters.limit));
    const q = qs.toString();
    return apiFetch<{ runs: import('./types').AutomationRunSummary[] }>(
      `/api/v1/projects/${projectId}/automation/runs${q ? `?${q}` : ''}`,
    );
  },
  getAutomationRun: (automationRunId: string) =>
    apiFetch<{ run: import('./types').AutomationRunDetail }>(
      `/api/v1/automation/runs/${automationRunId}`,
    ),
  automationAttachmentUrl: (attachmentId: string) =>
    `/api/v1/automation/attachments/${attachmentId}`,
  getAutomationAnalytics: (
    projectId: string,
    filters?: { branch?: string; limit?: number },
  ) => {
    const qs = new URLSearchParams();
    if (filters?.branch) qs.set('branch', filters.branch);
    if (filters?.limit) qs.set('limit', String(filters.limit));
    const q = qs.toString();
    return apiFetch<import('./types').AutomationAnalyticsResponse>(
      `/api/v1/projects/${projectId}/automation/analytics${q ? `?${q}` : ''}`,
    );
  },
  getItemAutomationHistory: (itemId: string, limit = 10) =>
    apiFetch<{ history: import('./types').TestItemAutomationHistoryEntry[] }>(
      `/api/v1/items/${itemId}/automation-history?limit=${limit}`,
    ),
  listAutomationAlerts: (projectId: string) =>
    apiFetch<{ alerts: import('./types').AutomationAlertWebhookSummary[] }>(
      `/api/v1/projects/${projectId}/automation/alerts`,
    ),
  createAutomationAlert: (
    projectId: string,
    payload: {
      name: string;
      channel: import('./types').AutomationAlertChannel;
      targetUrl: string;
      telegramChatId?: string | null;
      triggerOnFailure?: boolean;
      triggerOnRunClosed?: boolean;
      minPassRatePct?: number | null;
      branchFilter?: string | null;
      isEnabled?: boolean;
    },
  ) =>
    apiFetch<{ alert: import('./types').AutomationAlertWebhookSummary }>(
      `/api/v1/projects/${projectId}/automation/alerts`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateAutomationAlert: (
    projectId: string,
    alertId: string,
    payload: { isEnabled?: boolean; triggerOnRunClosed?: boolean },
  ) =>
    apiFetch<{ alert: import('./types').AutomationAlertWebhookSummary }>(
      `/api/v1/projects/${projectId}/automation/alerts/${alertId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  deleteAutomationAlert: (projectId: string, alertId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${projectId}/automation/alerts/${alertId}`, {
      method: 'DELETE',
    }),
  testAutomationAlert: (projectId: string, alertId: string) =>
    apiFetch<{ ok: boolean; error?: string }>(
      `/api/v1/projects/${projectId}/automation/alerts/${alertId}/test`,
      { method: 'POST' },
    ),
  listProjectAssignees: (projectId: string) =>
    apiFetch<{ users: import('./types').AssignableUserSummary[] }>(
      `/api/v1/projects/${projectId}/assignees`,
    ),
  bulkAssignRunItems: (
    runId: string,
    payload: { runItemIds: string[]; assignedTo: string | null },
  ) =>
    apiFetch<{ updatedCount: number }>(`/api/v1/runs/${runId}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getProjectDashboard: (projectId: string) =>
    apiFetch<import('./types').ProjectDashboardResponse>(
      `/api/v1/projects/${projectId}/dashboard`,
    ),
  ingestAutomationRun: (projectId: string, payload: Record<string, unknown>) =>
    apiFetch<{ run: import('./types').AutomationRunSummary; matchedCount: number }>(
      `/api/v1/projects/${projectId}/automation/ingest`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  getGithubSyncConfig: (projectId: string) =>
    apiFetch<{ config: import('./types').ProjectGithubConfigSummary | null }>(
      `/api/v1/projects/${projectId}/automation/github`,
    ),
  saveGithubSyncConfig: (
    projectId: string,
    payload: {
      repoFullName: string;
      workflowFile?: string | null;
      branchFilter?: string | null;
      artifactName?: string;
      token?: string | null;
      clearToken?: boolean;
      autoMarkAutomated?: boolean;
    },
  ) =>
    apiFetch<{ config: import('./types').ProjectGithubConfigSummary }>(
      `/api/v1/projects/${projectId}/automation/github`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    ),
  deleteGithubSyncConfig: (projectId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/projects/${projectId}/automation/github`, {
      method: 'DELETE',
    }),
  syncGithubActions: (
    projectId: string,
    payload: { limit?: number; linkedRunId?: string | null } = {},
  ) =>
    apiFetch<import('./types').GithubSyncResponse>(
      `/api/v1/projects/${projectId}/automation/github/sync`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  globalSearch: (q: string, limit = 8) =>
    apiFetch<import('./types').GlobalSearchResponse>(
      `/api/v1/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  listItemComments: (itemId: string) =>
    apiFetch<{ comments: import('./types').TestItemComment[] }>(
      `/api/v1/items/${itemId}/comments`,
    ),
  createItemComment: (itemId: string, body: string) =>
    apiFetch<{ comment: import('./types').TestItemComment }>(
      `/api/v1/items/${itemId}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      },
    ),
  deleteItemComment: (commentId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/comments/${commentId}`, {
      method: 'DELETE',
    }),
  listRunShares: (runId: string) =>
    apiFetch<{ shares: import('./types').RunReportShareSummary[] }>(
      `/api/v1/runs/${runId}/shares`,
    ),
  createRunShare: (
    runId: string,
    payload: { label?: string | null; expiresInDays?: number | null } = {},
  ) =>
    apiFetch<{ share: import('./types').RunReportShareSummary }>(
      `/api/v1/runs/${runId}/shares`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  revokeRunShare: (runId: string, shareId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/runs/${runId}/shares/${shareId}`, {
      method: 'DELETE',
    }),
  listSharedSteps: (projectId: string) =>
    apiFetch<{ sharedSteps: import('./types').SharedStepSummary[] }>(
      `/api/v1/projects/${projectId}/shared-steps`,
    ),
  createSharedStep: (
    projectId: string,
    payload: { title: string; steps: import('./types').SharedStepEntry[] },
  ) =>
    apiFetch<{ sharedStep: import('./types').SharedStepSummary }>(
      `/api/v1/projects/${projectId}/shared-steps`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  updateSharedStep: (
    stepId: string,
    payload: { title?: string; steps?: import('./types').SharedStepEntry[] },
  ) =>
    apiFetch<{ sharedStep: import('./types').SharedStepSummary }>(
      `/api/v1/shared-steps/${stepId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    ),
  deleteSharedStep: (stepId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/shared-steps/${stepId}`, {
      method: 'DELETE',
    }),
  listCustomFields: (projectId: string) =>
    apiFetch<{ fields: import('./types').ProjectCustomField[] }>(
      `/api/v1/projects/${projectId}/custom-fields`,
    ),
  createCustomField: (
    projectId: string,
    payload: {
      name: string;
      fieldKey?: string;
      fieldType: import('./types').CustomFieldType;
      options?: string[];
      isRequired?: boolean;
    },
  ) =>
    apiFetch<{ field: import('./types').ProjectCustomField }>(
      `/api/v1/projects/${projectId}/custom-fields`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),
  deleteCustomField: (fieldId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/custom-fields/${fieldId}`, {
      method: 'DELETE',
    }),
};
