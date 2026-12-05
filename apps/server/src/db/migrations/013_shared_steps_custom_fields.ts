import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('shared_steps')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('title', 'text', (col) => col.notNull())
    .addColumn('steps_json', 'text', (col) => col.notNull())
    .addColumn('created_by', 'text', (col) => col.references('users.id').onDelete('set null'))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .execute();

  await db.schema
    .createIndex('idx_shared_steps_project')
    .on('shared_steps')
    .column('project_id')
    .execute();

  await db.schema
    .alterTable('test_steps')
    .addColumn('shared_step_id', 'text', (col) =>
      col.references('shared_steps.id').onDelete('set null'),
    )
    .execute();

  await db.schema
    .createTable('project_custom_fields')
    .addColumn('id', 'text', (col) => col.primaryKey())
    .addColumn('project_id', 'text', (col) =>
      col.notNull().references('projects.id').onDelete('cascade'),
    )
    .addColumn('name', 'text', (col) => col.notNull())
    .addColumn('field_key', 'text', (col) => col.notNull())
    .addColumn('field_type', 'text', (col) => col.notNull())
    .addColumn('options_json', 'text', (col) => col.notNull().defaultTo('[]'))
    .addColumn('is_required', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('position', 'integer', (col) => col.notNull().defaultTo(0))
    .addColumn('created_at', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .addUniqueConstraint('uq_project_custom_fields_key', ['project_id', 'field_key'])
    .execute();

  await db.schema
    .createIndex('idx_project_custom_fields_project')
    .on('project_custom_fields')
    .column('project_id')
    .execute();

  await db.schema
    .alterTable('test_items')
    .addColumn('custom_fields_json', 'text')
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('test_items').dropColumn('custom_fields_json').execute();
  await db.schema.dropTable('project_custom_fields').ifExists().execute();
  await db.schema.alterTable('test_steps').dropColumn('shared_step_id').execute();
  await db.schema.dropTable('shared_steps').ifExists().execute();
}
