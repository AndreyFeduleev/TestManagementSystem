import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('test_plans')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('description', 'text')
    .addColumn('status', 'text', (col) => col.notNull().defaultTo('active'))
    .addColumn('due_date', 'text')
    .addColumn('created_by', 'text', (col) =>
      col.references('users.id').onDelete('set null'),
    )
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_test_plans_project_id')
    .on('test_plans')
    .column('project_id')
    .execute();

  await db.schema
    .alterTable('test_runs')
    .addColumn('plan_id', 'text')
    .execute();

  await db.schema
    .createIndex('idx_test_runs_plan_id')
    .on('test_runs')
    .column('plan_id')
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropIndex('idx_test_runs_plan_id').ifExists().execute();
  await db.schema.alterTable('test_runs').dropColumn('plan_id').execute();
  await db.schema.dropIndex('idx_test_plans_project_id').ifExists().execute();
  await db.schema.dropTable('test_plans').ifExists().execute();
}
