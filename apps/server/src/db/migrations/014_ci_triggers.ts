import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('project_ci_trigger_configs')
    .ifNotExists()
    .addColumn('project_id', 'text', (col) => col.primaryKey().references('projects.id').onDelete('cascade'))
    .addColumn('provider', 'text', (col) => col.notNull())
    .addColumn('base_url', 'text')
    .addColumn('repository', 'text', (col) => col.notNull())
    .addColumn('workflow_id', 'text')
    .addColumn('default_ref', 'text', (col) => col.notNull().defaultTo('main'))
    .addColumn('environments_json', 'text', (col) => col.notNull().defaultTo('[]'))
    .addColumn('encrypted_token', 'text')
    .addColumn('token_iv', 'text')
    .addColumn('token_auth_tag', 'text')
    .addColumn('updated_by_user_id', 'text')
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('project_ci_trigger_configs').ifExists().execute();
}
