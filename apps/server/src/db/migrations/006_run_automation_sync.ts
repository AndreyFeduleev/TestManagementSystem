import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('run_items')
    .addColumn('result_source', 'text')
    .execute();

  await db.schema
    .alterTable('run_items')
    .addColumn('automation_result_id', 'text', (col) =>
      col.references('automation_results.id').onDelete('set null'),
    )
    .execute();

  await db.schema
    .createIndex('idx_run_items_automation_result')
    .on('run_items')
    .columns(['automation_result_id'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .dropIndex('idx_run_items_automation_result')
    .ifExists()
    .execute();

  await db.schema
    .alterTable('run_items')
    .dropColumn('automation_result_id')
    .execute();

  await db.schema
    .alterTable('run_items')
    .dropColumn('result_source')
    .execute();
}
