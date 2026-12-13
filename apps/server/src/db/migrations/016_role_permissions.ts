import type { Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('role_permissions')
    .ifNotExists()
    .addColumn('role', 'text', (col) => col.notNull())
    .addColumn('permission', 'text', (col) => col.notNull())
    .addColumn('granted', 'integer', (col) => col.notNull().defaultTo(1))
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('pk_role_permissions', ['role', 'permission'])
    .execute();

  await db.schema
    .createTable('user_permission_overrides')
    .ifNotExists()
    .addColumn('user_id', 'text', (col) =>
      col.notNull().references('users.id').onDelete('cascade'),
    )
    .addColumn('permission', 'text', (col) => col.notNull())
    .addColumn('effect', 'text', (col) => col.notNull())
    .addColumn('updated_at', 'text', (col) => col.notNull())
    .addPrimaryKeyConstraint('pk_user_permission_overrides', ['user_id', 'permission'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('user_permission_overrides').ifExists().execute();
  await db.schema.dropTable('role_permissions').ifExists().execute();
}
