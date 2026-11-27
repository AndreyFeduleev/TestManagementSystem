import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('users')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('email', 'text', (col) => col.notNull().unique())
    .addColumn('password_hash', 'text')
    .addColumn('display_name', 'text', (col) => col.notNull())
    .addColumn('role', 'text', (col) => col.notNull().defaultTo('tester'))
    .addColumn('auth_provider', 'text', (col) => col.notNull().defaultTo('local'))
    .addColumn('external_subject', 'text')
    .addColumn('is_active', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('sessions')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('user_id', 'text', (col) =>
      col.notNull().references('users.id').onDelete('cascade'),
    )
    .addColumn('token_hash', 'text', (col) => col.notNull().unique())
    .addColumn('expires_at', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_sessions_token_hash')
    .on('sessions')
    .column('token_hash')
    .execute();

  await db.schema
    .createTable('audit_events')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('actor_user_id', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('action', 'text', (col) => col.notNull())
    .addColumn('entity_type', 'text', (col) => col.notNull())
    .addColumn('entity_id', 'text')
    .addColumn('metadata_json', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('projects')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('key', 'text', (col) => col.notNull().unique())
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    .addColumn('next_item_seq', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('is_archived', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('project_members')
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('user_id', 'text', (col) =>
      col.notNull().references('users.id').onDelete('cascade'),
    )
    .addColumn('role', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('pk_project_members', ['project_id', 'user_id'])
    .execute();

  await db.schema
    .createTable('suites')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('parent_id', 'text', (col) =>
      col.references('suites.id').onDelete('set null'),
    )
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    .addColumn('position', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('test_items')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('suite_id', 'text', (col) =>
      col.references('suites.id').onDelete('set null'),
    )
    .addColumn('code', 'text', (col) => col.notNull())
    .addColumn('kind', 'text', (col) => col.notNull())
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    .addColumn('preconditions', 'text')
    .addColumn('priority', 'text', (col) => col.notNull().defaultTo('medium'))
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('active'))
    .addColumn('automation_status', 'text', (col) => col.notNull().defaultTo('manual'))
    .addColumn('position', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('deleted_at', 'text')
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('updated_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .addUniqueConstraint('uq_test_items_project_code', ['project_id', 'code'])
    .execute();

  await db.schema
    .createIndex('idx_test_items_suite_pos')
    .on('test_items')
    .columns(['project_id', 'suite_id', 'position'])
    .execute();

  await db.schema
    .createIndex('idx_test_items_kind_status_deleted')
    .on('test_items')
    .columns(['project_id', 'kind', 'status', 'deleted_at'])
    .execute();

  await db.schema
    .createTable('test_steps')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('test_item_id', 'text', (col) =>
      col.notNull().references('test_items.id').onDelete('cascade'),
    )
    .addColumn('position', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('action', 'text', (col) => col.notNull())
    .addColumn('expected_result', 'text', (col) => col.notNull().defaultTo(''))
    .execute();

  await db.schema
    .createTable('checklist_items')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('test_item_id', 'text', (col) =>
      col.notNull().references('test_items.id').onDelete('cascade'),
    )
    .addColumn('section', 'text')
    .addColumn('position', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('expected_hint', 'text')
    .execute();

  await db.schema
    .createTable('tags')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (col) => col.notNull())
    .addUniqueConstraint('uq_tags_project_name', ['project_id', 'name'])
    .execute();

  await db.schema
    .createTable('test_item_tags')
    .addColumn('test_item_id', 'text', (col) =>
      col.notNull().references('test_items.id').onDelete('cascade'),
    )
    .addColumn('tag_id', 'text', (col) =>
      col.notNull().references('tags.id').onDelete('cascade'),
    )
    .addPrimaryKeyConstraint('pk_test_item_tags', ['test_item_id', 'tag_id'])
    .execute();

  await db.schema
    .createTable('test_runs')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    .addColumn('environment', 'text')
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('open'))
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('closed_at', 'text')
    .execute();

  await db.schema
    .createTable('run_items')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('run_id', 'text', (col) =>
      col.notNull().references('test_runs.id').onDelete('cascade'),
    )
    .addColumn('test_item_id', 'text', (col) =>
      col.references('test_items.id').onDelete('set null'),
    )
    .addColumn('snapshot_json', 'text', (col) => col.notNull())
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('untested'))
    .addColumn('item_results_json', 'text')
    .addColumn('actual_result', 'text')
    .addColumn('comment', 'text')
    .addColumn('executed_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('executed_at', 'text')
    .execute();

  await db.schema
    .createIndex('idx_run_items_run_status')
    .on('run_items')
    .columns(['run_id', 'status'])
    .execute();

  await db.schema
    .createTable('integrations')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('provider', 'text', (col) => col.notNull())
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('base_url', 'text', (col) => col.notNull())
    .addColumn('auth_type', 'text', (col) => col.notNull())
    .addColumn('credentials_encrypted', 'text')
    .addColumn('default_project_key', 'text')
    .addColumn('is_enabled', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('issue_links')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('test_item_id', 'text', (col) =>
      col.references('test_items.id').onDelete('cascade'),
    )
    .addColumn('run_item_id', 'text', (col) =>
      col.references('run_items.id').onDelete('cascade'),
    )
    .addColumn('provider', 'text', (col) => col.notNull())
    .addColumn('external_key', 'text', (col) => col.notNull())
    .addColumn('external_url', 'text')
    .addColumn('cached_title', 'text')
    .addColumn('cached_status', 'text')
    .addColumn('synced_at', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('issue_links').ifExists().execute();
  await db.schema.dropTable('integrations').ifExists().execute();
  await db.schema.dropTable('run_items').ifExists().execute();
  await db.schema.dropTable('test_runs').ifExists().execute();
  await db.schema.dropTable('test_item_tags').ifExists().execute();
  await db.schema.dropTable('tags').ifExists().execute();
  await db.schema.dropTable('checklist_items').ifExists().execute();
  await db.schema.dropTable('test_steps').ifExists().execute();
  await db.schema.dropTable('test_items').ifExists().execute();
  await db.schema.dropTable('suites').ifExists().execute();
  await db.schema.dropTable('project_members').ifExists().execute();
  await db.schema.dropTable('projects').ifExists().execute();
  await db.schema.dropTable('audit_events').ifExists().execute();
  await db.schema.dropTable('sessions').ifExists().execute();
  await db.schema.dropTable('users').ifExists().execute();
}
