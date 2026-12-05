import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('test_item_comments')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('test_item_id', 'text', (col) =>
      col.notNull().references('test_items.id').onDelete('cascade'),
    )
    .addColumn('author_id', 'text', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('body', 'text', (col) => col.notNull())
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_test_item_comments_item')
    .on('test_item_comments')
    .column('test_item_id')
    .execute();

  await db.schema
    .createTable('run_report_shares')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('run_id', 'text', (col) =>
      col.notNull().references('test_runs.id').onDelete('cascade'),
    )
    .addColumn('token', 'text', (col) => col.notNull().unique())
    .addColumn('label', 'text')
    .addColumn('expires_at', 'text')
    .addColumn('revoked_at', 'text')
    .addColumn('created_by', 'text', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_run_report_shares_run')
    .on('run_report_shares')
    .column('run_id')
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('run_report_shares').ifExists().execute();
  await db.schema.dropTable('test_item_comments').ifExists().execute();
}
