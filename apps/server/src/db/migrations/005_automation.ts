import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('project_api_tokens')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('token_prefix', 'text', (col) => col.notNull())
    .addColumn('token_hash', 'text', (col) => col.notNull().unique())
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('last_used_at', 'text')
    .addColumn('expires_at', 'text')
    .addColumn('revoked_at', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_project_api_tokens_project_revoked')
    .on('project_api_tokens')
    .columns(['project_id', 'revoked_at'])
    .execute();

  await db.schema
    .createTable('automation_runs')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('linked_run_id', 'text', (col) =>
      col.references('test_runs.id').onDelete('set null'),
    )
    .addColumn('token_id', 'text', (col) =>
      col.references('project_api_tokens.id').onDelete('set null'),
    )
    .addColumn('ci_provider', 'text', (col) => col.notNull().defaultTo('generic'))
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('branch', 'text')
    .addColumn('commit_sha', 'text')
    .addColumn('build_number', 'text')
    .addColumn('build_url', 'text')
    .addColumn('environment', 'text')
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('total_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('passed_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('failed_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('flaky_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('skipped_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('matched_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('duration_ms', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('started_at', 'text')
    .addColumn('finished_at', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_automation_runs_project_created')
    .on('automation_runs')
    .columns(['project_id', 'created_at'])
    .execute();

  await db.schema
    .createTable('automation_results')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('automation_run_id', 'text', (col) =>
      col.notNull().references('automation_runs.id').onDelete('cascade'),
    )
    .addColumn('test_item_id', 'text', (col) =>
      col.references('test_items.id').onDelete('set null'),
    )
    .addColumn('matched_code', 'text')
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('full_title', 'text')
    .addColumn('file_path', 'text')
    .addColumn('project_name', 'text')
    .addColumn('status', 'text', (col) => col.notNull())
    .addColumn('duration_ms', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('retry_count', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('error_message', 'text')
    .addColumn('stack_trace', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_automation_results_run_status')
    .on('automation_results')
    .columns(['automation_run_id', 'status'])
    .execute();

  await db.schema
    .createIndex('idx_automation_results_test_item')
    .on('automation_results')
    .columns(['test_item_id'])
    .execute();

  await db.schema
    .createTable('automation_attachments')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('automation_result_id', 'text', (col) =>
      col.notNull().references('automation_results.id').onDelete('cascade'),
    )
    .addColumn('file_name', 'text', (col) => col.notNull())
    .addColumn('mime_type', 'text', (col) => col.notNull())
    .addColumn('size_bytes', 'integer', (col) => col.notNull())
    .addColumn('storage_key', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_automation_attachments_result')
    .on('automation_attachments')
    .columns(['automation_result_id'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('automation_attachments').ifExists().execute();
  await db.schema.dropTable('automation_results').ifExists().execute();
  await db.schema.dropTable('automation_runs').ifExists().execute();
  await db.schema.dropTable('project_api_tokens').ifExists().execute();
}
