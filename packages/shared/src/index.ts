import { z } from 'zod';

export const APP_VERSION = '1.0.0';

export const UserRoleSchema = z.enum(['admin', 'lead', 'tester', 'viewer']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const AuthModeSchema = z.enum(['single-user', 'multi-user']);
export type AuthMode = z.infer<typeof AuthModeSchema>;

export const TestItemKindSchema = z.enum(['case', 'checklist']);
export type TestItemKind = z.infer<typeof TestItemKindSchema>;

export const PrioritySchema = z.enum(['critical', 'high', 'medium', 'low']);
export type Priority = z.infer<typeof PrioritySchema>;

export const TestItemStatusSchema = z.enum(['draft', 'active', 'deprecated']);
export type TestItemStatus = z.infer<typeof TestItemStatusSchema>;

export const AutomationStatusSchema = z.enum(['manual', 'automated']);
export type AutomationStatus = z.infer<typeof AutomationStatusSchema>;

export const RunStatusSchema = z.enum(['open', 'closed']);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const RunItemStatusSchema = z.enum([
  'untested',
  'passed',
  'failed',
  'blocked',
  'skipped',
]);
export type RunItemStatus = z.infer<typeof RunItemStatusSchema>;

export const IssueProviderSchema = z.enum(['youtrack', 'jira', 'redmine', 'generic']);
export type IssueProvider = z.infer<typeof IssueProviderSchema>;

export const DbDialectSchema = z.enum(['sqlite', 'postgres']);
export type DbDialect = z.infer<typeof DbDialectSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  dbDialect: DbDialectSchema,
  authMode: AuthModeSchema,
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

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

export const PermissionSchema = z.enum(ALL_PERMISSIONS);
export type Permission = z.infer<typeof PermissionSchema>;

export const ROLE_PERMISSIONS: Record<Permission, readonly UserRole[]> = {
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

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[permission].includes(role);
}

export function getDefaultPermissionsForRole(role: UserRole): Permission[] {
  return ALL_PERMISSIONS.filter((p) => ROLE_PERMISSIONS[p].includes(role));
}

export const UserPermissionOverridesSchema = z.object({
  allow: z.array(PermissionSchema),
  deny: z.array(PermissionSchema),
});
export type UserPermissionOverrides = z.infer<typeof UserPermissionOverridesSchema>;

export const PublicUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  displayName: z.string(),
  role: UserRoleSchema,
  isActive: z.boolean(),
  createdAt: z.string(),
  permissions: z.array(PermissionSchema).optional(),
  permissionOverrides: UserPermissionOverridesSchema.optional(),
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const UpdateRolePermissionsInputSchema = z.object({
  permissions: z.array(PermissionSchema).max(50),
});
export type UpdateRolePermissionsInput = z.infer<typeof UpdateRolePermissionsInputSchema>;

export const UpdateUserPermissionsInputSchema = z.object({
  allow: z.array(PermissionSchema).max(50),
  deny: z.array(PermissionSchema).max(50),
});
export type UpdateUserPermissionsInput = z.infer<typeof UpdateUserPermissionsInputSchema>;

export const AuthMeResponseSchema = z.object({
  authMode: AuthModeSchema,
  needsSetup: z.boolean(),
  user: PublicUserSchema.nullable(),
});
export type AuthMeResponse = z.infer<typeof AuthMeResponseSchema>;

const EmailField = z
  .string()
  .trim()
  .email('Enter a valid email address (e.g. user@company.com)');
const NewPasswordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128);
const DisplayNameField = z
  .string()
  .trim()
  .min(1, 'Display name is required')
  .max(100);

export const SetupAdminInputSchema = z.object({
  email: EmailField,
  password: NewPasswordField,
  displayName: DisplayNameField,
});
export type SetupAdminInput = z.infer<typeof SetupAdminInputSchema>;

export const LoginInputSchema = z.object({
  email: EmailField,
  password: z.string().min(1, 'Password is required').max(128),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const CreateUserInputSchema = z.object({
  email: EmailField,
  password: NewPasswordField,
  displayName: DisplayNameField,
  role: UserRoleSchema,
});
export type CreateUserInput = z.infer<typeof CreateUserInputSchema>;

export const UpdateUserInputSchema = z.object({
  displayName: DisplayNameField.optional(),
  role: UserRoleSchema.optional(),
  isActive: z.boolean().optional(),
  password: NewPasswordField.optional(),
});
export type UpdateUserInput = z.infer<typeof UpdateUserInputSchema>;

export const AuthTokenPurposeSchema = z.enum(['invite', 'password_reset']);
export type AuthTokenPurpose = z.infer<typeof AuthTokenPurposeSchema>;

export const InviteUserInputSchema = z.object({
  email: EmailField,
  displayName: DisplayNameField,
  role: UserRoleSchema,
});
export type InviteUserInput = z.infer<typeof InviteUserInputSchema>;

export const ActivateAccountInputSchema = z.object({
  token: z.string().trim().min(16).max(256),
  password: NewPasswordField,
});
export type ActivateAccountInput = z.infer<typeof ActivateAccountInputSchema>;

export const ForgotPasswordInputSchema = z.object({
  email: EmailField,
});
export type ForgotPasswordInput = z.infer<typeof ForgotPasswordInputSchema>;

export const ResetPasswordInputSchema = z.object({
  token: z.string().trim().min(16).max(256),
  password: NewPasswordField,
});
export type ResetPasswordInput = z.infer<typeof ResetPasswordInputSchema>;

export const ChangePasswordInputSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: NewPasswordField,
});
export type ChangePasswordInput = z.infer<typeof ChangePasswordInputSchema>;

export const AuditEventSchema = z.object({
  id: z.string(),
  actorUserId: z.string().nullable(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.string().nullable(),
  metadata: z.record(z.unknown()).nullable(),
  createdAt: z.string(),
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const CreateProjectInputSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2, 'Project code must be 2–16 characters (no spaces)')
    .max(16, 'Project code must be at most 16 characters')
    .regex(
      /^[A-Za-z][A-Za-z0-9_-]*$/,
      'Must start with a Latin letter and contain only Latin letters, digits, "-" or "_" (no spaces)',
    ),
  name: z.string().trim().min(1, 'Project name is required').max(120),
  description: z.string().max(2000).nullable().optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectInputSchema>;

export const UpdateProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).nullable().optional(),
  isArchived: z.boolean().optional(),
});
export type UpdateProjectInput = z.infer<typeof UpdateProjectInputSchema>;

export const CopyProjectInputSchema = CreateProjectInputSchema;
export type CopyProjectInput = z.infer<typeof CopyProjectInputSchema>;

export const ProjectMemberRoleSchema = z.enum(['lead', 'tester', 'viewer']);
export type ProjectMemberRole = z.infer<typeof ProjectMemberRoleSchema>;

export const ProjectMemberInputSchema = z.object({
  userId: z.string().min(1),
  role: ProjectMemberRoleSchema,
});

export const UpdateProjectMembersInputSchema = z.object({
  userIds: z.array(z.string().min(1)).max(500).optional(),
  members: z.array(ProjectMemberInputSchema).max(500).optional(),
});
export type UpdateProjectMembersInput = z.infer<typeof UpdateProjectMembersInputSchema>;

export const CreateSuiteInputSchema = z.object({
  parentId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().max(2000).nullable().optional(),
  position: z.number().int().min(0).optional(),
});
export type CreateSuiteInput = z.infer<typeof CreateSuiteInputSchema>;

export const UpdateSuiteInputSchema = z.object({
  parentId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(2000).nullable().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateSuiteInput = z.infer<typeof UpdateSuiteInputSchema>;

export const CopySuiteInputSchema = z.object({
  targetProjectId: z.string().optional(),
  targetParentId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(160).optional(),
});
export type CopySuiteInput = z.infer<typeof CopySuiteInputSchema>;

export const TestStepInputSchema = z.object({
  action: z.string().trim().min(1).max(4000),
  expectedResult: z.string().max(4000).default(''),
  sharedStepId: z.string().nullable().optional(),
});
export type TestStepInput = z.infer<typeof TestStepInputSchema>;

export const CustomFieldValuesSchema = z.record(
  z.string().min(1).max(64),
  z.union([z.string().max(2000), z.boolean(), z.null()]),
);
export type CustomFieldValues = z.infer<typeof CustomFieldValuesSchema>;

export const ChecklistItemInputSchema = z.object({
  section: z.string().trim().max(120).nullable().optional(),
  title: z.string().trim().min(1).max(1000),
  expectedHint: z.string().max(2000).nullable().optional(),
});
export type ChecklistItemInput = z.infer<typeof ChecklistItemInputSchema>;

export const CreateTestItemInputSchema = z.object({
  suiteId: z.string().nullable().optional(),
  kind: TestItemKindSchema,
  title: z.string().trim().min(1).max(240),
  description: z.string().max(5000).nullable().optional(),
  preconditions: z.string().max(5000).nullable().optional(),
  priority: PrioritySchema.default('medium'),
  status: TestItemStatusSchema.default('active'),
  automationStatus: AutomationStatusSchema.default('manual'),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  steps: z.array(TestStepInputSchema).max(200).optional(),
  checklistItems: z.array(ChecklistItemInputSchema).max(500).optional(),
  customFields: CustomFieldValuesSchema.optional(),
});
export type CreateTestItemInput = z.infer<typeof CreateTestItemInputSchema>;

export const UpdateTestItemInputSchema = z.object({
  suiteId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(240).optional(),
  description: z.string().max(5000).nullable().optional(),
  preconditions: z.string().max(5000).nullable().optional(),
  priority: PrioritySchema.optional(),
  status: TestItemStatusSchema.optional(),
  automationStatus: AutomationStatusSchema.optional(),
  position: z.number().int().min(0).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  steps: z.array(TestStepInputSchema).max(200).optional(),
  checklistItems: z.array(ChecklistItemInputSchema).max(500).optional(),
  customFields: CustomFieldValuesSchema.optional(),
});
export type UpdateTestItemInput = z.infer<typeof UpdateTestItemInputSchema>;

export const CopyTestItemInputSchema = z.object({
  targetProjectId: z.string().optional(),
  targetSuiteId: z.string().nullable().optional(),
  title: z.string().trim().min(1).max(240).optional(),
});
export type CopyTestItemInput = z.infer<typeof CopyTestItemInputSchema>;

export const CsvFieldNameSchema = z.enum([
  'code',
  'kind',
  'suite_path',
  'title',
  'description',
  'preconditions',
  'priority',
  'status',
  'automation_status',
  'tags',
  'step_section',
  'step_action',
  'step_expected',
]);
export type CsvFieldName = z.infer<typeof CsvFieldNameSchema>;

export const CsvImportModeSchema = z.enum(['create', 'upsert']);
export type CsvImportMode = z.infer<typeof CsvImportModeSchema>;

export const CsvDelimiterSchema = z.enum([',', ';']);
export type CsvDelimiter = z.infer<typeof CsvDelimiterSchema>;

export const ImportRowModeSchema = z.enum(['items', 'single_checklist']);
export type ImportRowMode = z.infer<typeof ImportRowModeSchema>;

const TabularImportOptionsFields = {
  columnMap: z.record(CsvFieldNameSchema, z.string()).optional(),
  defaultKind: TestItemKindSchema.optional(),
  defaultSuitePath: z.string().trim().max(400).nullable().optional(),
  defaultPriority: PrioritySchema.optional(),
  rowMode: ImportRowModeSchema.optional(),
  defaultChecklistTitle: z.string().trim().max(240).optional(),
  mergeToDescription: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  splitMultilineSteps: z.boolean().optional(),
};

export const CsvPreviewInputSchema = z.object({
  csvText: z.string().min(1),
  delimiter: CsvDelimiterSchema.optional(),
  maxPreviewItems: z.coerce.number().int().min(1).max(500).optional(),
  ...TabularImportOptionsFields,
});
export type CsvPreviewInput = z.infer<typeof CsvPreviewInputSchema>;

export const CsvImportInputSchema = z.object({
  csvText: z.string().min(1),
  mode: CsvImportModeSchema.default('create'),
  delimiter: CsvDelimiterSchema.optional(),
  ...TabularImportOptionsFields,
});
export type CsvImportInput = z.infer<typeof CsvImportInputSchema>;

export const CreateRunInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  environment: z.string().trim().max(120).nullable().optional(),
  planId: z.string().uuid().nullable().optional(),
  itemIds: z.array(z.string()).optional(),
  suiteIds: z.array(z.string()).optional(),
  includeAllActive: z.boolean().optional(),
});
export type CreateRunInput = z.infer<typeof CreateRunInputSchema>;

export const UpdateRunInputSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  environment: z.string().trim().max(120).nullable().optional(),
  planId: z.string().uuid().nullable().optional(),
  status: RunStatusSchema.optional(),
});
export type UpdateRunInput = z.infer<typeof UpdateRunInputSchema>;

export const SubItemResultSchema = z.object({
  itemId: z.string(),
  status: RunItemStatusSchema,
  note: z.string().max(1000).optional(),
});
export type SubItemResult = z.infer<typeof SubItemResultSchema>;

export const UpdateRunItemInputSchema = z.object({
  status: RunItemStatusSchema.optional(),
  itemResults: z.array(SubItemResultSchema).optional(),
  subItemPatch: SubItemResultSchema.optional(),
  actualResult: z.string().max(4000).nullable().optional(),
  comment: z.string().max(4000).nullable().optional(),
  assignedTo: z.string().trim().min(1).max(80).nullable().optional(),
});
export type UpdateRunItemInput = z.infer<typeof UpdateRunItemInputSchema>;

export const BulkAssignRunItemsInputSchema = z.object({
  runItemIds: z.array(z.string().min(1)).min(1).max(1000),
  assignedTo: z.string().trim().min(1).max(80).nullable(),
});
export type BulkAssignRunItemsInput = z.infer<typeof BulkAssignRunItemsInputSchema>;

export const ALLOWED_ATTACHMENT_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'application/json',
  'application/pdf',
  'text/csv',
  'application/zip',
] as const;

export const UploadAttachmentInputSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  dataBase64: z.string().min(1),
});
export type UploadAttachmentInput = z.infer<typeof UploadAttachmentInputSchema>;

export const JsonImportItemSchema = z.object({
  code: z.string().trim().min(1).max(60).optional(),
  kind: TestItemKindSchema.default('case'),
  title: z.string().trim().min(1).max(240),
  suitePath: z.string().trim().max(400).nullable().optional().default(null),
  description: z.string().max(10000).nullable().optional().default(null),
  preconditions: z.string().max(10000).nullable().optional().default(null),
  priority: PrioritySchema.default('medium'),
  status: TestItemStatusSchema.default('draft'),
  automationStatus: AutomationStatusSchema.default('manual'),
  tags: z.array(z.string().trim().min(1).max(64)).optional().default([]),
  steps: z.array(TestStepInputSchema).optional().default([]),
  checklistItems: z.array(ChecklistItemInputSchema).optional().default([]),
  customFields: CustomFieldValuesSchema.optional(),
});
export type JsonImportItem = z.infer<typeof JsonImportItemSchema>;

export const JsonExportBundleSchema = z.object({
  format: z.literal('testfed-json'),
  version: z.literal(1),
  exportedAt: z.string(),
  project: z.object({
    key: z.string(),
    name: z.string(),
  }),
  items: z.array(JsonImportItemSchema),
});
export type JsonExportBundle = z.infer<typeof JsonExportBundleSchema>;

export const JsonImportInputSchema = z.object({
  mode: CsvImportModeSchema.default('create'),
  bundle: z.union([
    JsonExportBundleSchema,
    z.object({
      items: z.array(JsonImportItemSchema),
    }),
  ]),
});
export type JsonImportInput = z.infer<typeof JsonImportInputSchema>;

export const XlsxPreviewInputSchema = z.object({
  dataBase64: z.string().min(1),
  sheetName: z.string().trim().min(1).max(120).optional(),
  maxPreviewItems: z.coerce.number().int().min(1).max(500).optional(),
  ...TabularImportOptionsFields,
});
export type XlsxPreviewInput = z.infer<typeof XlsxPreviewInputSchema>;

export const XlsxImportInputSchema = z.object({
  mode: CsvImportModeSchema.default('create'),
  dataBase64: z.string().min(1),
  sheetName: z.string().trim().min(1).max(120).optional(),
  ...TabularImportOptionsFields,
});
export type XlsxImportInput = z.infer<typeof XlsxImportInputSchema>;

export const MarkdownPreviewInputSchema = z.object({
  markdownText: z.string().min(1),
});
export type MarkdownPreviewInput = z.infer<typeof MarkdownPreviewInputSchema>;

export const MarkdownImportInputSchema = z.object({
  mode: CsvImportModeSchema.default('create'),
  markdownText: z.string().optional(),
  items: z.array(JsonImportItemSchema).optional(),
});
export type MarkdownImportInput = z.infer<typeof MarkdownImportInputSchema>;

export const ReorderSuitesInputSchema = z.object({
  suiteId: z.string().min(1),
  targetParentId: z.string().nullable(),
  position: z.number().int().min(0),
});
export type ReorderSuitesInput = z.infer<typeof ReorderSuitesInputSchema>;

export const LdapLoginInputSchema = z.object({
  username: z.string().trim().min(1).max(200),
  password: z.string().min(1).max(200),
});
export type LdapLoginInput = z.infer<typeof LdapLoginInputSchema>;

export const AuthProvidersResponseSchema = z.object({
  oidc: z.object({
    enabled: z.boolean(),
    label: z.string(),
  }),
  ldap: z.object({
    enabled: z.boolean(),
    label: z.string(),
  }),
});
export type AuthProvidersResponse = z.infer<typeof AuthProvidersResponseSchema>;

export const CreateIssueLinkInputSchema = z.object({
  provider: IssueProviderSchema.default('generic'),
  externalKey: z.string().trim().min(1).max(100),
  externalUrl: z.string().trim().url().max(2000).nullable().optional(),
  cachedTitle: z.string().max(300).nullable().optional(),
  cachedStatus: z.string().max(80).nullable().optional(),
});
export type CreateIssueLinkInput = z.infer<typeof CreateIssueLinkInputSchema>;

export function computeChecklistStatus(
  totalItems: number,
  results: readonly { status: RunItemStatus }[],
): RunItemStatus {
  if (totalItems <= 0 || results.length === 0) {
    return 'untested';
  }
  if (results.some((r) => r.status === 'failed')) {
    return 'failed';
  }
  if (results.some((r) => r.status === 'blocked')) {
    return 'blocked';
  }
  const evaluated = results.filter((r) => r.status !== 'untested');
  if (evaluated.length < totalItems) {
    return 'untested';
  }
  if (evaluated.some((r) => r.status === 'passed')) {
    return 'passed';
  }
  return 'skipped';
}

export const ActiveTrackerProviderSchema = z.enum(['youtrack', 'jira']);
export type ActiveTrackerProvider = z.infer<typeof ActiveTrackerProviderSchema>;

export const TrackerAuthTypeSchema = z.enum(['bearer', 'basic']);
export type TrackerAuthType = z.infer<typeof TrackerAuthTypeSchema>;

export const CreateIntegrationInputSchema = z.object({
  provider: ActiveTrackerProviderSchema,
  name: z.string().trim().min(1).max(120),
  baseUrl: z.string().trim().url().max(500),
  authType: TrackerAuthTypeSchema.default('bearer'),
  credentials: z.string().min(1).max(2000),
  defaultProjectKey: z.string().trim().min(1).max(50),
  isEnabled: z.boolean().default(true),
});
export type CreateIntegrationInput = z.infer<typeof CreateIntegrationInputSchema>;

export const UpdateIntegrationInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  baseUrl: z.string().trim().url().max(500).optional(),
  authType: TrackerAuthTypeSchema.optional(),
  credentials: z.string().min(1).max(2000).optional(),
  defaultProjectKey: z.string().trim().min(1).max(50).optional(),
  isEnabled: z.boolean().optional(),
});
export type UpdateIntegrationInput = z.infer<typeof UpdateIntegrationInputSchema>;

export const TrackerCustomFieldTypeSchema = z.enum([
  'enum',
  'multi_enum',
  'text',
  'owned',
  'multi_owned',
  'state',
  'user',
  'multi_user',
  'version',
  'multi_version',
  'build',
  'date',
  'period',
]);
export type TrackerCustomFieldType = z.infer<typeof TrackerCustomFieldTypeSchema>;

export const TrackerCustomFieldInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  value: z.string().trim().min(1).max(500),
  type: TrackerCustomFieldTypeSchema.default('enum'),
  rawType: z.string().trim().max(120).optional(),
});
export type TrackerCustomFieldInput = z.infer<typeof TrackerCustomFieldInputSchema>;

export interface RemoteTrackerFieldMeta {
  name: string;
  required: boolean;
  type: TrackerCustomFieldType;
  rawType?: string;
  defaultValue?: string;
  options: string[];
}

export const CreateRemoteBugInputSchema = z.object({
  integrationId: z.string().optional(),
  projectKey: z.string().trim().min(1).max(50).optional(),
  title: z.string().trim().min(1).max(250),
  description: z.string().max(15000).default(''),
  issueType: z.string().trim().min(1).max(60).default('Bug'),
  customFields: z.array(TrackerCustomFieldInputSchema).max(20).optional(),
});
export type CreateRemoteBugInput = z.infer<typeof CreateRemoteBugInputSchema>;

export const SearchRemoteIssuesInputSchema = z.object({
  integrationId: z.string().min(1),
  query: z.string().trim().max(500).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(25),
});
export type SearchRemoteIssuesInput = z.infer<typeof SearchRemoteIssuesInputSchema>;

export const CreateRetestRunInputSchema = z.object({
  title: z.string().trim().min(1, 'Run title is required').max(160),
  environment: z.string().trim().max(120).nullable().optional(),
  integrationId: z.string().min(1),
  issueKeys: z.array(z.string().trim().min(1).max(100)).min(1).max(50),
});
export type CreateRetestRunInput = z.infer<typeof CreateRetestRunInputSchema>;

export const UpdateRemoteIssueStatusInputSchema = z.object({
  status: z.string().trim().min(1, 'Target status is required').max(80),
  comment: z.string().trim().max(4000).optional(),
});
export type UpdateRemoteIssueStatusInput = z.infer<typeof UpdateRemoteIssueStatusInputSchema>;

// Extensibility contracts for v0.2+ issue tracker integrations
export interface TrackerConfig {
  provider: IssueProvider;
  baseUrl: string;
  authType: 'bearer' | 'basic' | 'api_key';
  credentials: string;
  defaultProjectKey?: string | null;
}

export interface ExternalIssueSummary {
  key: string;
  url: string;
  title: string;
  status: string;
  description?: string | null;
}

export interface CreateIssueInput {
  projectKey?: string;
  title: string;
  description: string;
  priority?: Priority;
  customFields?: TrackerCustomFieldInput[];
}

export interface IssueTrackerAdapter {
  readonly provider: IssueProvider;
  testConnection(config: TrackerConfig): Promise<{ ok: boolean; message?: string }>;
  getIssue(config: TrackerConfig, key: string): Promise<ExternalIssueSummary>;
  createIssue(config: TrackerConfig, draft: CreateIssueInput): Promise<ExternalIssueSummary>;
  getRequiredFields?(
    config: TrackerConfig,
    projectKey?: string,
  ): Promise<RemoteTrackerFieldMeta[]>;
  searchIssues?(
    config: TrackerConfig,
    query: string,
    limit?: number,
  ): Promise<ExternalIssueSummary[]>;
  updateIssueStatus?(
    config: TrackerConfig,
    key: string,
    targetStatus: string,
    comment?: string,
  ): Promise<ExternalIssueSummary>;
}

// Extensibility contract for import/export formats (CSV in v0.1; JSON/MD/XLSX in v0.3)
export interface ImportExportDriver<TOptions = Record<string, unknown>, TResult = unknown> {
  readonly format: string;
  exportData(payload: unknown, options?: TOptions): Promise<Uint8Array | string>;
  importData(input: Uint8Array | string, options?: TOptions): Promise<TResult>;
}

// v0.5.0 Personal Productivity: Bulk Actions & Rerun Failed
export const BulkItemsActionInputSchema = z.object({
  itemIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(['move', 'set_priority', 'add_tags', 'trash']),
  suiteId: z.string().nullable().optional(),
  priority: PrioritySchema.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
});
export type BulkItemsActionInput = z.infer<typeof BulkItemsActionInputSchema>;

export const RerunFailedInputSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  environment: z.string().trim().max(120).nullable().optional(),
  statuses: z
    .array(z.enum(['failed', 'blocked', 'skipped', 'untested']))
    .min(1)
    .default(['failed', 'blocked']),
});
export type RerunFailedInput = z.infer<typeof RerunFailedInputSchema>;

// v0.6.0 Automation Monitoring & Playwright Ingest (Stage 1A)
export const CiProviderSchema = z.enum(['github', 'gitlab', 'jenkins', 'generic']);
export type CiProvider = z.infer<typeof CiProviderSchema>;

export const AutomationRunStatusSchema = z.enum([
  'passed',
  'failed',
  'running',
  'queued',
  'canceled',
  'timed_out',
]);
export type AutomationRunStatus = z.infer<typeof AutomationRunStatusSchema>;

export const AutomationResultStatusSchema = z.enum([
  'passed',
  'failed',
  'flaky',
  'skipped',
  'timed_out',
  'interrupted',
]);
export type AutomationResultStatus = z.infer<typeof AutomationResultStatusSchema>;

export const RunResultSourceSchema = z.enum(['manual', 'automation']);
export type RunResultSource = z.infer<typeof RunResultSourceSchema>;

export const CreateProjectApiTokenInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  expiresInDays: z.number().int().min(1).max(3650).optional(),
});
export type CreateProjectApiTokenInput = z.infer<typeof CreateProjectApiTokenInputSchema>;

export const AutomationAttachmentInputSchema = z.object({
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().min(1).max(120),
  dataBase64: z.string().min(1),
});
export type AutomationAttachmentInput = z.infer<typeof AutomationAttachmentInputSchema>;

export const NormalizedAutomationResultInputSchema = z.object({
  title: z.string().trim().min(1).max(500),
  fullTitle: z.string().trim().max(1000).nullable().optional(),
  filePath: z.string().trim().max(500).nullable().optional(),
  projectName: z.string().trim().max(120).nullable().optional(),
  status: AutomationResultStatusSchema,
  durationMs: z.number().int().min(0).max(86_400_000).default(0),
  retryCount: z.number().int().min(0).max(50).default(0),
  tags: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  matchedCode: z.string().trim().max(60).nullable().optional(),
  errorMessage: z.string().max(10_000).nullable().optional(),
  stackTrace: z.string().max(50_000).nullable().optional(),
  attachments: z.array(AutomationAttachmentInputSchema).max(5).optional(),
});
export type NormalizedAutomationResultInput = z.infer<
  typeof NormalizedAutomationResultInputSchema
>;

function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export const AutomationIngestInputSchema = z
  .object({
    ciProvider: CiProviderSchema.default('generic'),
    title: z.string().trim().max(240).optional(),
    branch: z.string().trim().max(200).nullable().optional(),
    commitSha: z.string().trim().max(80).nullable().optional(),
    buildNumber: z.string().trim().max(80).nullable().optional(),
    buildUrl: z
      .string()
      .trim()
      .max(2000)
      .refine((v) => v === '' || isSafeHttpUrl(v), {
        message: 'buildUrl must be a valid http(s) URL',
      })
      .nullable()
      .optional(),
    environment: z.string().trim().max(120).nullable().optional(),
    durationMs: z.number().int().min(0).max(86_400_000).optional(),
    startedAt: z.string().trim().max(60).nullable().optional(),
    finishedAt: z.string().trim().max(60).nullable().optional(),
    linkedRunId: z.string().trim().min(1).max(80).nullable().optional(),
    overwriteManual: z.boolean().default(false),
    autoMarkAutomated: z.boolean().default(false),
    results: z.array(NormalizedAutomationResultInputSchema).max(5000).optional(),
    playwrightReport: z.record(z.unknown()).optional(),
    junitXml: z.string().min(1).max(20_000_000).optional(),
    allureResults: z.array(z.record(z.unknown())).max(5000).optional(),
  })
  .refine(
    (d) =>
      Boolean(d.playwrightReport) ||
      Boolean(d.junitXml) ||
      (Array.isArray(d.allureResults) && d.allureResults.length > 0) ||
      (Array.isArray(d.results) && d.results.length > 0),
    {
      message: 'Either playwrightReport or non-empty results array is required',
    },
  );
export type AutomationIngestInput = z.infer<typeof AutomationIngestInputSchema>;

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

export interface LinkedRunSyncSummary {
  linkedRunId: string;
  updatedCount: number;
  skippedManualCount: number;
  skippedClosedRun: boolean;
}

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

export interface AutomationIngestResponse {
  run: AutomationRunSummary;
  matchedCodes: string[];
  unmatchedCount: number;
  linkedRunSync?: LinkedRunSyncSummary;
}

export const AutomationAlertChannelSchema = z.enum([
  'generic',
  'slack',
  'mattermost',
  'telegram',
]);
export type AutomationAlertChannel = z.infer<typeof AutomationAlertChannelSchema>;

export const CreateAutomationAlertWebhookInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    channel: AutomationAlertChannelSchema,
    targetUrl: z.string().trim().min(1).max(2000),
    telegramChatId: z.string().trim().max(120).nullable().optional(),
    triggerOnFailure: z.boolean().default(true),
    triggerOnRunClosed: z.boolean().optional().default(false),
    minPassRatePct: z.number().int().min(1).max(100).nullable().optional(),
    branchFilter: z.string().trim().max(200).nullable().optional(),
    isEnabled: z.boolean().default(true),
  })
  .superRefine((d, ctx) => {
    if (d.channel === 'telegram') {
      if (!d.telegramChatId || !d.telegramChatId.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['telegramChatId'],
          message: 'Telegram chat ID is required',
        });
      }
    } else if (!isSafeHttpUrl(d.targetUrl)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetUrl'],
        message: 'targetUrl must be a valid http(s) URL',
      });
    }
  });
export type CreateAutomationAlertWebhookInput = z.infer<
  typeof CreateAutomationAlertWebhookInputSchema
>;

export const UpdateAutomationAlertWebhookInputSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  channel: AutomationAlertChannelSchema.optional(),
  targetUrl: z.string().trim().min(1).max(2000).optional(),
  telegramChatId: z.string().trim().max(120).nullable().optional(),
  triggerOnFailure: z.boolean().optional(),
  triggerOnRunClosed: z.boolean().optional(),
  minPassRatePct: z.number().int().min(1).max(100).nullable().optional(),
  branchFilter: z.string().trim().max(200).nullable().optional(),
  isEnabled: z.boolean().optional(),
});
export type UpdateAutomationAlertWebhookInput = z.infer<
  typeof UpdateAutomationAlertWebhookInputSchema
>;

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
      stats: {
        total: number;
        untested: number;
        passed: number;
        failed: number;
        blocked: number;
        skipped: number;
      };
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

export const TestPlanStatusSchema = z.enum(['active', 'completed']);
export type TestPlanStatus = z.infer<typeof TestPlanStatusSchema>;

export const CreateTestPlanInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).nullable().optional(),
  dueDate: z.string().trim().max(40).nullable().optional(),
});
export type CreateTestPlanInput = z.infer<typeof CreateTestPlanInputSchema>;

export const UpdateTestPlanInputSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  status: TestPlanStatusSchema.optional(),
  dueDate: z.string().trim().max(40).nullable().optional(),
});
export type UpdateTestPlanInput = z.infer<typeof UpdateTestPlanInputSchema>;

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
  stats: {
    total: number;
    untested: number;
    passed: number;
    failed: number;
    blocked: number;
    skipped: number;
  };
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

export const GithubSyncConfigInputSchema = z.object({
  repoFullName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'Format must be owner/repo'),
  workflowFile: z.string().trim().max(200).nullable().optional(),
  branchFilter: z.string().trim().max(200).nullable().optional(),
  artifactName: z.string().trim().min(1).max(120).default('playwright-report'),
  token: z.string().trim().max(500).nullable().optional(),
  clearToken: z.boolean().optional(),
  autoMarkAutomated: z.boolean().optional().default(false),
});
export type GithubSyncConfigInput = z.infer<typeof GithubSyncConfigInputSchema>;

export const GithubSyncTriggerInputSchema = z.object({
  limit: z.number().int().min(1).max(20).optional().default(5),
  linkedRunId: z.string().trim().min(1).max(80).nullable().optional(),
});
export type GithubSyncTriggerInput = z.infer<typeof GithubSyncTriggerInputSchema>;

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

// Stage 9: Global Search, Case Comments & Public Share Report Links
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

export const CreateTestItemCommentInputSchema = z.object({
  body: z.string().trim().min(1, 'Comment cannot be empty').max(4000),
});
export type CreateTestItemCommentInput = z.infer<typeof CreateTestItemCommentInputSchema>;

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

export const CreateRunReportShareInputSchema = z.object({
  label: z.string().trim().max(120).nullable().optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});
export type CreateRunReportShareInput = z.infer<typeof CreateRunReportShareInputSchema>;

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

// Stage 10: Shared Steps & Project Custom Fields
export const SharedStepEntrySchema = z.object({
  action: z.string().trim().min(1).max(4000),
  expectedResult: z.string().max(4000).default(''),
});
export type SharedStepEntry = z.infer<typeof SharedStepEntrySchema>;

export const CreateSharedStepInputSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(160),
  steps: z.array(SharedStepEntrySchema).min(1, 'At least one step is required').max(100),
});
export type CreateSharedStepInput = z.infer<typeof CreateSharedStepInputSchema>;

export const UpdateSharedStepInputSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  steps: z.array(SharedStepEntrySchema).min(1).max(100).optional(),
});
export type UpdateSharedStepInput = z.infer<typeof UpdateSharedStepInputSchema>;

export interface SharedStepSummary {
  id: string;
  projectId: string;
  title: string;
  steps: SharedStepEntry[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CustomFieldTypeSchema = z.enum(['text', 'select', 'url', 'boolean']);
export type CustomFieldType = z.infer<typeof CustomFieldTypeSchema>;

export const CreateCustomFieldInputSchema = z.object({
  name: z.string().trim().min(1, 'Field name is required').max(100),
  fieldKey: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,48}$/, 'Key must be lowercase letters, digits, or underscores')
    .optional(),
  fieldType: CustomFieldTypeSchema.default('text'),
  options: z.array(z.string().trim().min(1).max(120)).max(50).optional().default([]),
  isRequired: z.boolean().optional().default(false),
});
export type CreateCustomFieldInput = z.infer<typeof CreateCustomFieldInputSchema>;

export const UpdateCustomFieldInputSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  fieldType: CustomFieldTypeSchema.optional(),
  options: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  isRequired: z.boolean().optional(),
  position: z.number().int().min(0).optional(),
});
export type UpdateCustomFieldInput = z.infer<typeof UpdateCustomFieldInputSchema>;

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

export const CreateCrossProjectRunInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).nullable().optional(),
  environment: z.string().trim().max(120).nullable().optional(),
  projectIds: z.array(z.string().min(1)).min(1),
  itemIds: z.array(z.string().min(1)).optional(),
});
export type CreateCrossProjectRunInput = z.infer<typeof CreateCrossProjectRunInputSchema>;
