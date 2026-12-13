import { Migrator, type Migration, type MigrationProvider } from 'kysely';
import type { Kysely } from 'kysely';
import * as m001 from './migrations/001_initial_schema.js';
import * as m002 from './migrations/002_attachments.js';
import * as m003 from './migrations/003_item_revisions.js';
import * as m004 from './migrations/004_auth_tokens.js';
import * as m005 from './migrations/005_automation.js';
import * as m006 from './migrations/006_run_automation_sync.js';
import * as m007 from './migrations/007_automation_alerts.js';
import * as m008 from './migrations/008_run_item_assignees.js';
import * as m009 from './migrations/009_alert_run_closed.js';
import * as m010 from './migrations/010_test_plans.js';
import * as m011 from './migrations/011_github_ci_sync.js';
import * as m012 from './migrations/012_comments_and_report_shares.js';
import * as m013 from './migrations/013_shared_steps_custom_fields.js';
import * as m014 from './migrations/014_ci_triggers.js';
import * as m015 from './migrations/015_api_runner.js';
import * as m016 from './migrations/016_role_permissions.js';
import type { Database } from './types.js';

const migrations: Record<string, Migration> = {
  '001_initial_schema': m001,
  '002_attachments': m002,
  '003_item_revisions': m003,
  '004_auth_tokens': m004,
  '005_automation': m005,
  '006_run_automation_sync': m006,
  '007_automation_alerts': m007,
  '008_run_item_assignees': m008,
  '009_alert_run_closed': m009,
  '010_test_plans': m010,
  '011_github_ci_sync': m011,
  '012_comments_and_report_shares': m012,
  '013_shared_steps_custom_fields': m013,
  '014_ci_triggers': m014,
  '015_api_runner': m015,
  '016_role_permissions': m016,
};

const staticProvider: MigrationProvider = {
  async getMigrations() {
    return migrations;
  },
};

export async function runMigrations(db: Kysely<Database>): Promise<void> {
  const migrator = new Migrator({
    db,
    provider: staticProvider,
  });

  const { error } = await migrator.migrateToLatest();
  if (error) {
    throw error;
  }
}
