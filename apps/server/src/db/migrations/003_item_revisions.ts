import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('test_item_revisions')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('test_item_id', 'text', (col) =>
      col.notNull().references('test_items.id').onDelete('cascade'),
    )
    .addColumn('version', 'integer', (col) => col.notNull())
    .addColumn('change_type', 'text', (col) => col.notNull())
    .addColumn('snapshot_json', 'text', (col) => col.notNull())
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_test_item_revisions_item_ver')
    .unique()
    .on('test_item_revisions')
    .columns(['test_item_id', 'version'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('test_item_revisions').ifExists().execute();
}
