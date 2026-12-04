import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('automation_alert_webhooks')
    .addColumn('trigger_on_run_closed', 'integer', (col) => col.notNull().defaultTo(0))
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('automation_alert_webhooks')
    .dropColumn('trigger_on_run_closed')
    .execute();
}
