import type {
  AuthTokenPurpose,
  AutomationAlertChannel,
  AutomationResultStatus,
  AutomationRunStatus,
  AutomationStatus,
  CiProvider,
  IssueProvider,
  Permission,
  Priority,
  RunItemStatus,
  RunResultSource,
  RunStatus,
  TestItemKind,
  TestItemStatus,
  UserRole,
} from '@testfed/shared';

export interface UsersTable {
  id: string;
  email: string;
  password_hash: string | null;
  display_name: string;
  role: UserRole;
  auth_provider: string;
  external_subject: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface SessionsTable {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  created_at: string;
}

export interface AuditEventsTable {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  metadata_json: string | null;
  created_at: string;
}

export interface ProjectsTable {
  id: string;
  key: string;
  name: string;
  description: string | null;
  next_item_seq: number;
  is_archived: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectMembersTable {
  project_id: string;
  user_id: string;
  role: UserRole;
  created_at: string;
}

export interface SuitesTable {
  id: string;
  project_id: string;
  parent_id: string | null;
  title: string;
  description: string | null;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface TestItemApiSpecsTable {
  item_id: string;
  method: string;
  path_or_url: string;
  headers_json: string;
  body: string | null;
  expected_status: number;
  expected_body_contains: string | null;
  timeout_ms: number;
  updated_at: string;
}

export interface ProjectEnvSecretsTable {
  id: string;
  project_id: string;
  environment_name: string;
  encrypted_headers: string;
  headers_iv: string;
  headers_auth_tag: string;
  updated_at: string;
}

export interface TestItemsTable {
  id: string;
  project_id: string;
  suite_id: string | null;
  code: string;
  kind: TestItemKind;
  title: string;
  description: string | null;
  preconditions: string | null;
  priority: Priority;
  status: TestItemStatus;
  automation_status: AutomationStatus;
  position: number;
  custom_fields_json?: string | null;
  deleted_at: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TestStepsTable {
  id: string;
  test_item_id: string;
  position: number;
  action: string;
  expected_result: string;
  shared_step_id?: string | null;
}

export interface ChecklistItemsTable {
  id: string;
  test_item_id: string;
  section: string | null;
  position: number;
  title: string;
  expected_hint: string | null;
}

export interface TagsTable {
  id: string;
  project_id: string;
  name: string;
}

export interface TestItemTagsTable {
  test_item_id: string;
  tag_id: string;
}

export interface TestRunsTable {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  environment: string | null;
  status: RunStatus;
  plan_id: string | null;
  created_by: string | null;
  created_at: string;
  closed_at: string | null;
}

export interface RunItemsTable {
  id: string;
  run_id: string;
  test_item_id: string | null;
  snapshot_json: string;
  status: RunItemStatus;
  item_results_json: string | null;
  actual_result: string | null;
  comment: string | null;
  executed_by: string | null;
  executed_at: string | null;
  result_source: RunResultSource | null;
  automation_result_id: string | null;
  assigned_to: string | null;
}

export interface IntegrationsTable {
  id: string;
  project_id: string;
  provider: IssueProvider;
  name: string;
  base_url: string;
  auth_type: string;
  credentials_encrypted: string | null;
  default_project_key: string | null;
  is_enabled: number;
  created_at: string;
  updated_at: string;
}

export interface IssueLinksTable {
  id: string;
  project_id: string;
  test_item_id: string | null;
  run_item_id: string | null;
  provider: IssueProvider;
  external_key: string;
  external_url: string | null;
  cached_title: string | null;
  cached_status: string | null;
  synced_at: string | null;
  created_at: string;
}

export interface AttachmentsTable {
  id: string;
  project_id: string;
  test_item_id: string | null;
  run_item_id: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  uploaded_by: string | null;
  created_at: string;
}

export interface TestItemRevisionsTable {
  id: string;
  test_item_id: string;
  version: number;
  change_type: 'created' | 'updated' | 'restored' | 'imported';
  snapshot_json: string;
  created_by: string | null;
  created_at: string;
}

export interface AuthTokensTable {
  id: string;
  user_id: string;
  token_hash: string;
  purpose: AuthTokenPurpose;
  expires_at: string;
  used_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProjectApiTokensTable {
  id: string;
  project_id: string;
  name: string;
  token_prefix: string;
  token_hash: string;
  created_by: string | null;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AutomationRunsTable {
  id: string;
  project_id: string;
  linked_run_id: string | null;
  token_id: string | null;
  ci_provider: CiProvider;
  title: string;
  branch: string | null;
  commit_sha: string | null;
  build_number: string | null;
  build_url: string | null;
  environment: string | null;
  status: AutomationRunStatus;
  total_count: number;
  passed_count: number;
  failed_count: number;
  flaky_count: number;
  skipped_count: number;
  matched_count: number;
  duration_ms: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface AutomationResultsTable {
  id: string;
  automation_run_id: string;
  test_item_id: string | null;
  matched_code: string | null;
  title: string;
  full_title: string | null;
  file_path: string | null;
  project_name: string | null;
  status: AutomationResultStatus;
  duration_ms: number;
  retry_count: number;
  error_message: string | null;
  stack_trace: string | null;
  created_at: string;
}

export interface AutomationAttachmentsTable {
  id: string;
  project_id: string;
  automation_result_id: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_key: string;
  created_at: string;
}

export interface AutomationAlertWebhooksTable {
  id: string;
  project_id: string;
  name: string;
  channel: AutomationAlertChannel;
  target_url_encrypted: string;
  target_preview: string;
  telegram_chat_id: string | null;
  trigger_on_failure: number;
  trigger_on_run_closed: number;
  min_pass_rate_pct: number | null;
  branch_filter: string | null;
  is_enabled: number;
  last_triggered_at: string | null;
  last_status: string | null;
  last_error: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Database {
  test_item_api_specs: TestItemApiSpecsTable;
  project_env_secrets: ProjectEnvSecretsTable;
  users: UsersTable;
  sessions: SessionsTable;
  auth_tokens: AuthTokensTable;
  audit_events: AuditEventsTable;
  projects: ProjectsTable;
  project_members: ProjectMembersTable;
  suites: SuitesTable;
  test_items: TestItemsTable;
  test_steps: TestStepsTable;
  checklist_items: ChecklistItemsTable;
  tags: TagsTable;
  test_item_tags: TestItemTagsTable;
  test_runs: TestRunsTable;
  run_items: RunItemsTable;
  integrations: IntegrationsTable;
  issue_links: IssueLinksTable;
  attachments: AttachmentsTable;
  test_item_revisions: TestItemRevisionsTable;
  project_api_tokens: ProjectApiTokensTable;
  automation_runs: AutomationRunsTable;
  automation_results: AutomationResultsTable;
  automation_attachments: AutomationAttachmentsTable;
  automation_alert_webhooks: AutomationAlertWebhooksTable;
  test_plans: TestPlansTable;
  project_github_configs: ProjectGithubConfigsTable;
  project_ci_trigger_configs: ProjectCiTriggerConfigsTable;
  test_item_comments: TestItemCommentsTable;
  run_report_shares: RunReportSharesTable;
  shared_steps: SharedStepsTable;
  project_custom_fields: ProjectCustomFieldsTable;
  role_permissions: RolePermissionsTable;
  user_permission_overrides: UserPermissionOverridesTable;
}

export interface RolePermissionsTable {
  role: UserRole;
  permission: Permission;
  granted: number;
  updated_at: string;
}

export interface UserPermissionOverridesTable {
  user_id: string;
  permission: Permission;
  effect: 'allow' | 'deny';
  updated_at: string;
}

export interface ProjectCiTriggerConfigsTable {
  project_id: string;
  provider: 'gitlab' | 'github';
  base_url: string | null;
  repository: string;
  workflow_id: string | null;
  default_ref: string;
  environments_json: string;
  encrypted_token: string | null;
  token_iv: string | null;
  token_auth_tag: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TestPlansTable {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  status: 'active' | 'completed';
  due_date: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectGithubConfigsTable {
  project_id: string;
  repo_full_name: string;
  workflow_file: string | null;
  branch_filter: string | null;
  artifact_name: string;
  token_encrypted: string | null;
  token_preview: string | null;
  auto_mark_automated: number;
  last_synced_at: string | null;
  last_sync_status: string | null;
  last_sync_message: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TestItemCommentsTable {
  id: string;
  test_item_id: string;
  author_id: string | null;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface RunReportSharesTable {
  id: string;
  run_id: string;
  token: string;
  label: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface SharedStepsTable {
  id: string;
  project_id: string;
  title: string;
  steps_json: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectCustomFieldsTable {
  id: string;
  project_id: string;
  name: string;
  field_key: string;
  field_type: 'text' | 'select' | 'url' | 'boolean';
  options_json: string;
  is_required: number;
  position: number;
  created_at: string;
  updated_at: string;
}

export interface TestItemApiSpecsTable {
  item_id: string;
  method: string;
  path_or_url: string;
  headers_json: string;
  body: string | null;
  expected_status: number;
  expected_body_contains: string | null;
  timeout_ms: number;
  updated_at: string;
}

export interface ProjectEnvSecretsTable {
  id: string;
  project_id: string;
  environment_name: string;
  encrypted_headers: string;
  headers_iv: string;
  headers_auth_tag: string;
  updated_at: string;
}
