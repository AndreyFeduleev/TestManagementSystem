export type UserRole = 'admin' | 'lead' | 'tester' | 'viewer';
export type AuthMode = 'single-user' | 'multi-user';
export type TestItemKind = 'case' | 'checklist';
export type Priority = 'critical' | 'high' | 'medium' | 'low';
export type TestItemStatus = 'draft' | 'active' | 'deprecated';
export type AutomationStatus = 'manual' | 'automated';
export type RunStatus = 'open' | 'closed';
export type RunItemStatus = 'untested' | 'passed' | 'failed' | 'blocked' | 'skipped';
export type IssueProvider = 'youtrack' | 'jira' | 'redmine' | 'generic';

export const ALL_PERMISSIONS = [
  'users.manage',
  'projects.manage',
  'projects.edit',
  'projects.delete',
  'integrations.manage',
  'items.write',
  'items.purge',
  'runs.write',
  'runs.manage',
  'items.read',
  'runs.read',
  'export.csv',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Permission, readonly UserRole[]> = {
  'users.manage': ['admin'],
  'projects.manage': ['admin', 'lead'],
  'projects.edit': ['admin', 'lead'],
  'projects.delete': ['admin', 'lead'],
  'integrations.manage': ['admin', 'lead'],
  'items.write': ['admin', 'lead', 'tester'],
  'items.purge': ['admin', 'lead'],
  'runs.write': ['admin', 'lead', 'tester'],
  'runs.manage': ['admin', 'lead'],
  'items.read': ['admin', 'lead', 'tester', 'viewer'],
  'runs.read': ['admin', 'lead', 'tester', 'viewer'],
  'export.csv': ['admin', 'lead', 'tester', 'viewer'],
};

export interface UserPermissionOverrides {
  allow: Permission[];
  deny: Permission[];
}

export function can(
  subject: UserRole | Pick<PublicUser, 'role' | 'permissions'> | null | undefined,
  permission: Permission,
): boolean {
  if (!subject) return false;
  if (typeof subject === 'string') {
    return ROLE_PERMISSIONS[permission].includes(subject);
  }
  if (subject.role === 'admin') return true;
  if (subject.permissions) {
    return subject.permissions.includes(permission);
  }
  return ROLE_PERMISSIONS[permission].includes(subject.role);
}

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  permissions?: Permission[];
  permissionOverrides?: UserPermissionOverrides;
}

export interface AuthMeResponse {
  authMode: AuthMode;
  needsSetup: boolean;
  user: PublicUser | null;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  dbDialect: 'sqlite' | 'postgres';
  authMode: AuthMode;
}

export interface Project {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  caseCount: number;
  checklistCount: number;
  activeRunCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Suite {
  id: string;
  projectId: string;
  parentId: string | null;
  title: string;
  description: string | null;
  position: number;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TestItemSummary {
  id: string;
  projectId: string;
  suiteId: string | null;
  code: string;
  kind: TestItemKind;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  position: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  tags: string[];
  customFields?: Record<string, string | boolean>;
  stepCount: number;
  checklistItemCount: number;
}

export interface IssueLink {
  id: string;
  provider: IssueProvider;
  externalKey: string;
  externalUrl: string | null;
  cachedTitle: string | null;
  cachedStatus: string | null;
}

export interface Attachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export interface TestItemDetail extends Omit<TestItemSummary, 'stepCount' | 'checklistItemCount'> {
  steps: {
    id: string;
    position: number;
    action: string;
    expectedResult: string;
    sharedStepId?: string | null;
    sharedStepTitle?: string | null;
    sharedStepSteps?: { action: string; expectedResult: string }[];
  }[];
  checklistItems: {
    id: string;
    section: string | null;
    position: number;
    title: string;
    expectedHint: string | null;
  }[];
  issueLinks: IssueLink[];
  attachments?: Attachment[];
}

export type ImportRowMode = 'items' | 'single_checklist';

export interface TabularImportOptions {
  delimiter?: ',' | ';';
  sheetName?: string;
  columnMap?: Record<string, string>;
  defaultKind?: TestItemKind;
  defaultSuitePath?: string | null;
  defaultPriority?: Priority;
  rowMode?: ImportRowMode;
  defaultChecklistTitle?: string;
  mergeToDescription?: string[];
  splitMultilineSteps?: boolean;
  maxPreviewItems?: number;
}

export interface EditableImportItem {
  code: string | null;
  kind: TestItemKind;
  suitePath: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
}

export interface CsvPreviewResponse {
  detectedDelimiter?: ',' | ';';
  sheetNames?: string[];
  selectedSheet?: string;
  headers: string[];
  sampleRows: string[][];
  suggestedMapping: Record<string, string>;
  totalRows: number;
  parsedItemsCount: number;
  caseCount: number;
  checklistCount: number;
  previewItems: EditableImportItem[];
  warnings: string[];
  errors: string[];
}

export interface CsvImportSummary {
  createdCases: number;
  createdChecklists: number;
  updatedItems: number;
  createdSuites: number;
  warnings: string[];
}

export interface RunStats {
  total: number;
  untested: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}

export interface TestRun {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  environment: string | null;
  status: RunStatus;
  planId?: string | null;
  createdBy: string | null;
  createdAt: string;
  closedAt: string | null;
  stats: RunStats;
}

export interface GlobalRunSummary extends TestRun {
  projectKey: string;
  projectName: string;
}

export type TestPlanStatus = 'active' | 'completed';

export interface TestPlanSummary {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: TestPlanStatus;
  dueDate: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  runCount: number;
  openRunCount: number;
  passRatePct: number;
  progressPct: number;
  stats: RunStats;
}

export type RunDiffCategory =
  | 'regression'
  | 'fixed'
  | 'added'
  | 'removed'
  | 'changed'
  | 'unchanged';

export interface RunComparisonEntry {
  testItemId: string;
  code: string;
  title: string;
  baseStatus: RunItemStatus | null;
  targetStatus: RunItemStatus | null;
  category: RunDiffCategory;
}

export interface RunComparisonResponse {
  baseRun: {
    id: string;
    title: string;
    environment: string | null;
    createdAt: string;
  };
  targetRun: {
    id: string;
    title: string;
    environment: string | null;
    createdAt: string;
  };
  summary: {
    total: number;
    regressions: number;
    fixed: number;
    added: number;
    removed: number;
    changed: number;
    unchanged: number;
  };
  entries: RunComparisonEntry[];
}

export interface SubItemResult {
  itemId: string;
  status: RunItemStatus;
  note?: string;
}

export interface RunItemSnapshot {
  code: string;
  kind: TestItemKind;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  tags: string[];
  steps: { id: string; position: number; action: string; expectedResult: string }[];
  checklistItems: {
    id: string;
    section: string | null;
    position: number;
    title: string;
    expectedHint: string | null;
  }[];
}

export type RunResultSource = 'manual' | 'automation';

export interface RunItemAutomationSummary {
  resultId: string;
  automationRunId: string;
  ciProvider: CiProvider;
  runTitle: string;
  branch: string | null;
  commitSha: string | null;
  buildNumber: string | null;
  buildUrl: string | null;
  status: AutomationResultStatus;
  durationMs: number;
  retryCount: number;
  errorMessage: string | null;
  stackTrace: string | null;
  attachments: AutomationAttachmentRecord[];
  createdAt: string;
}

export interface RunItem {
  id: string;
  runId: string;
  testItemId: string | null;
  snapshot: RunItemSnapshot;
  status: RunItemStatus;
  itemResults: SubItemResult[];
  actualResult: string | null;
  comment: string | null;
  executedBy: string | null;
  executedAt: string | null;
  resultSource: RunResultSource | null;
  automationResultId: string | null;
  assignedTo?: string | null;
  assignedToName?: string | null;
  lastAutomation?: RunItemAutomationSummary | null;
  issueLinks: IssueLink[];
  attachments?: Attachment[];
}

export interface AuditEvent {
  id: string;
  actorUserId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface ProjectIntegration {
  id: string;
  projectId: string;
  provider: 'youtrack' | 'jira';
  name: string;
  baseUrl: string;
  authType: 'bearer' | 'basic';
  defaultProjectKey: string | null;
  isEnabled: boolean;
  hasCredentials: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TestItemRevisionSnapshot {
  suiteId: string | null;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automationStatus: AutomationStatus;
  tags: string[];
  steps: { action: string; expectedResult: string }[];
  checklistItems: { section: string | null; title: string; expectedHint: string | null }[];
}

export interface TestItemRevision {
  id: string;
  testItemId: string;
  version: number;
  changeType: 'created' | 'updated' | 'restored' | 'imported';
  snapshot: TestItemRevisionSnapshot;
  createdBy: string | null;
  authorName: string | null;
  createdAt: string;
}

export interface AuthProvidersResponse {
  oidc: { enabled: boolean; label: string };
  ldap: { enabled: boolean; label: string };
}

export interface RemoteIssueSummary {
  key: string;
  url: string;
  title: string;
  status: string;
  description?: string | null;
}

export interface ProjectMemberOption {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  isActive?: boolean;
}

export type TrackerCustomFieldType =
  | 'enum'
  | 'multi_enum'
  | 'text'
  | 'owned'
  | 'multi_owned'
  | 'state'
  | 'user'
  | 'multi_user'
  | 'version'
  | 'multi_version'
  | 'build'
  | 'date'
  | 'period';

export interface TrackerCustomFieldInput {
  name: string;
  value: string;
  type: TrackerCustomFieldType;
  rawType?: string;
}

export interface RemoteTrackerFieldMeta {
  name: string;
  required: boolean;
  type: TrackerCustomFieldType;
  rawType?: string;
  defaultValue?: string;
  options: string[];
}

export type CiProvider = 'github' | 'gitlab' | 'jenkins' | 'generic';
export type AutomationRunStatus =
  | 'passed'
  | 'failed'
  | 'running'
  | 'queued'
  | 'canceled'
  | 'timed_out';
export type AutomationResultStatus =
  | 'passed'
  | 'failed'
  | 'flaky'
  | 'skipped'
  | 'timed_out'
  | 'interrupted';

export interface ProjectApiTokenSummary {
  id: string;
  projectId: string;
  name: string;
  tokenPrefix: string;
  createdBy: string | null;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface AutomationAttachmentRecord {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AutomationResultRecord {
  id: string;
  automationRunId: string;
  testItemId: string | null;
  matchedCode: string | null;
  title: string;
  fullTitle: string | null;
  filePath: string | null;
  projectName: string | null;
  status: AutomationResultStatus;
  durationMs: number;
  retryCount: number;
  errorMessage: string | null;
  stackTrace: string | null;
  attachments: AutomationAttachmentRecord[];
  createdAt: string;
}

export interface AutomationRunSummary {
  id: string;
  projectId: string;
  linkedRunId: string | null;
  ciProvider: CiProvider;
  title: string;
  branch: string | null;
  commitSha: string | null;
  buildNumber: string | null;
  buildUrl: string | null;
  environment: string | null;
  status: AutomationRunStatus;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  flakyCount: number;
  skippedCount: number;
  matchedCount: number;
  durationMs: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface AutomationRunDetail extends AutomationRunSummary {
  results: AutomationResultRecord[];
}

export type AutomationAlertChannel = 'generic' | 'slack' | 'mattermost' | 'telegram';

export interface AutomationAlertWebhookSummary {
  id: string;
  projectId: string;
  name: string;
  channel: AutomationAlertChannel;
  targetPreview: string;
  telegramChatId: string | null;
  triggerOnFailure: boolean;
  triggerOnRunClosed: boolean;
  minPassRatePct: number | null;
  branchFilter: string | null;
  isEnabled: boolean;
  lastTriggeredAt: string | null;
  lastStatus: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationTrendPoint {
  runId: string;
  title: string;
  branch: string | null;
  ciProvider: CiProvider;
  status: AutomationRunStatus;
  totalCount: number;
  passedCount: number;
  failedCount: number;
  flakyCount: number;
  passRatePct: number;
  durationMs: number;
  createdAt: string;
}

export interface FlakyTestSummary {
  key: string;
  testItemId: string | null;
  matchedCode: string | null;
  title: string;
  filePath: string | null;
  totalRuns: number;
  failCount: number;
  flakyCount: number;
  flipCount: number;
  totalRetries: number;
  flakinessScore: number;
  lastStatus: AutomationResultStatus;
  lastSeenAt: string;
}

export interface AutomationAnalyticsResponse {
  summary: {
    totalRuns: number;
    avgPassRatePct: number;
    avgDurationMs: number;
    failedRunsCount: number;
    flakyTestsCount: number;
  };
  trend: AutomationTrendPoint[];
  flakyTests: FlakyTestSummary[];
}

export interface TestItemAutomationHistoryEntry {
  resultId: string;
  automationRunId: string;
  runTitle: string;
  ciProvider: CiProvider;
  branch: string | null;
  commitSha: string | null;
  buildUrl: string | null;
  status: AutomationResultStatus;
  durationMs: number;
  retryCount: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface AssignableUserSummary {
  id: string;
  displayName: string;
  email: string;
  role: UserRole;
}

export interface ProjectDashboardResponse {
  project: {
    id: string;
    key: string;
    name: string;
    description: string | null;
  };
  repository: {
    totalItems: number;
    casesCount: number;
    checklistsCount: number;
    automatedCount: number;
    toAutomateCount: number;
    manualCount: number;
    automationCoveragePct: number;
    byPriority: {
      critical: number;
      high: number;
      medium: number;
      low: number;
    };
  };
  runs: {
    totalRuns: number;
    openRunsCount: number;
    closedRunsCount: number;
    recentRuns: Array<{
      id: string;
      title: string;
      environment: string | null;
      status: RunStatus;
      createdAt: string;
      stats: RunStats;
    }>;
  };
  automation: {
    totalRuns: number;
    avgPassRatePct: number;
    flakyTestsCount: number;
    lastRun: {
      id: string;
      title: string;
      status: AutomationRunStatus;
      branch: string | null;
      passRatePct: number;
      createdAt: string;
    } | null;
  };
  issues: {
    totalLinkedIssues: number;
    recentIssues: Array<{
      id: string;
      provider: IssueProvider;
      externalKey: string;
      externalUrl: string | null;
      cachedTitle: string | null;
      cachedStatus: string | null;
      createdAt: string;
    }>;
  };
}

export interface ProjectGithubConfigSummary {
  projectId: string;
  repoFullName: string;
  workflowFile: string | null;
  branchFilter: string | null;
  artifactName: string;
  hasToken: boolean;
  tokenPreview: string | null;
  autoMarkAutomated: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string | null;
  lastSyncMessage: string | null;
  updatedAt: string;
}

export interface GithubSyncResponse {
  syncedCount: number;
  skippedCount: number;
  runs: AutomationRunSummary[];
  message: string;
}

export interface GlobalSearchProjectHit {
  id: string;
  key: string;
  name: string;
}

export interface GlobalSearchItemHit {
  id: string;
  projectId: string;
  projectKey: string;
  code: string;
  kind: TestItemKind;
  title: string;
  priority: Priority;
}

export interface GlobalSearchRunHit {
  id: string;
  projectId: string;
  projectKey: string;
  title: string;
  status: RunStatus;
  environment: string | null;
}

export interface GlobalSearchPlanHit {
  id: string;
  projectId: string;
  projectKey: string;
  title: string;
  status: 'active' | 'completed';
}

export interface GlobalSearchResponse {
  query: string;
  projects: GlobalSearchProjectHit[];
  items: GlobalSearchItemHit[];
  runs: GlobalSearchRunHit[];
  plans: GlobalSearchPlanHit[];
}

export interface TestItemComment {
  id: string;
  testItemId: string;
  authorId: string | null;
  authorName: string;
  authorEmail: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface RunReportShareSummary {
  id: string;
  runId: string;
  token: string;
  sharePath: string;
  label: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface SharedStepEntry {
  action: string;
  expectedResult: string;
}

export interface SharedStepSummary {
  id: string;
  projectId: string;
  title: string;
  steps: SharedStepEntry[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CustomFieldType = 'text' | 'select' | 'url' | 'boolean';

export interface ProjectCustomField {
  id: string;
  projectId: string;
  name: string;
  fieldKey: string;
  fieldType: CustomFieldType;
  options: string[];
  isRequired: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}
