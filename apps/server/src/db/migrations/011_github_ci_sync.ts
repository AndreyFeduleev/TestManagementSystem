import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('project_github_configs')
    .addColumn('project_id', 'text', (col) =>
      col.primaryKey().references('projects.id').onDelete('cascade'),
    )
    .addColumn('repo_full_name', 'text', (col) => col.notNull())
    .addColumn('workflow_file', 'text')
    .addColumn('branch_filter', 'text')
    .addColumn('artifact_name', 'text', (col) => col.notNull().defaultTo('playwright-report'))
    .addColumn('token_encrypted', 'text')
    .addColumn('token_preview', 'text')
    .addColumn('auto_mark_automated', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('last_synced_at', 'text')
    .addColumn('last_sync_status', 'text')
    .addColumn('last_sync_message', 'text')
    .addColumn('updated_by', 'text', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('project_github_configs').ifExists().execute();
}
