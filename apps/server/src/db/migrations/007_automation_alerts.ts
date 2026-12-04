import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('automation_alert_webhooks')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('channel', 'text', (col) => col.notNull())
    .addColumn('target_url_encrypted', 'text', (col) => col.notNull())
    .addColumn('target_preview', 'text', (col) => col.notNull())
    .addColumn('telegram_chat_id', 'text')
    .addColumn('trigger_on_failure', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('min_pass_rate_pct', 'integer')
    .addColumn('branch_filter', 'text')
    .addColumn('is_enabled', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('last_triggered_at', 'text')
    .addColumn('last_status', 'text')
    .addColumn('last_error', 'text')
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_automation_alert_webhooks_project')
    .on('automation_alert_webhooks')
    .columns(['project_id'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .dropIndex('idx_automation_alert_webhooks_project')
    .ifExists()
    .execute();
  await db.schema.dropTable('automation_alert_webhooks').ifExists().execute();
}
