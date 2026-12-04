import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('run_items')
    .addColumn('assigned_to', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .execute();

  await db.schema
    .createIndex('idx_run_items_assigned_to')
    .on('run_items')
    .columns(['assigned_to'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .dropIndex('idx_run_items_assigned_to')
    .ifExists()
    .execute();

  await db.schema
    .alterTable('run_items')
    .dropColumn('assigned_to')
    .execute();
}
