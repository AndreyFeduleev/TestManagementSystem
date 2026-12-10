import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('test_item_api_specs')
    .ifNotExists()
    .addColumn('item_id', 'text', (col) => col.primaryKey().references('test_items.id').onDelete('cascade'))
    .addColumn('method', 'text', (col) => col.notNull().defaultTo('GET'))
    .addColumn('path_or_url', 'text', (col) => col.notNull())
    .addColumn('headers_json', 'text', (col) => col.notNull().defaultTo('{}'))
    .addColumn('body', 'text')
    .addColumn('expected_status', 'integer', (col) => col.notNull().defaultTo(200))
    .addColumn('expected_body_contains', 'text')
    .addColumn('timeout_ms', 'integer', (col) => col.notNull().defaultTo(10000))
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createTable('project_env_secrets')
    .ifNotExists()
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) => col.notNull().references('projects.id').onDelete('cascade'))
    .addColumn('environment_name', 'text', (col) => col.notNull())
    .addColumn('encrypted_headers', 'text', (col) => col.notNull())
    .addColumn('headers_iv', 'text', (col) => col.notNull())
    .addColumn('headers_auth_tag', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_project_env_secrets_proj_env')
    .ifNotExists()
    .on('project_env_secrets')
    .columns(['project_id', 'environment_name'])
    .unique()
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('project_env_secrets').ifExists().execute();
  await db.schema.dropTable('test_item_api_specs').ifExists().execute();
}
