import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { sql } from 'kysely';
import { afterEach, describe, expect, it } from 'vitest';
import { APP_VERSION, HealthResponseSchema } from '@testfed/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

const EXPECTED_TABLES = [
  'attachments',
  'audit_events',
  'auth_tokens',
  'automation_alert_webhooks',
  'automation_attachments',
  'automation_results',
  'automation_runs',
  'checklist_items',
  'integrations',
  'issue_links',
  'project_api_tokens',
  'project_ci_trigger_configs',
  'project_custom_fields',
  'project_env_secrets',
  'project_github_configs',
  'project_members',
  'projects',
  'role_permissions',
  'run_items',
  'run_report_shares',
  'sessions',
  'shared_steps',
  'suites',
  'tags',
  'test_item_api_specs',
  'test_item_comments',
  'test_item_revisions',
  'test_item_tags',
  'test_items',
  'test_plans',
  'test_runs',
  'test_steps',
  'user_permission_overrides',
  'users',
];

describe('Stage 1: DB migrations, Health API, and LocalDiskStorage', () => {
  const handles: DbHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('runs initial migrations on :memory: SQLite, creates all 15 tables, and enables foreign keys', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);

    await runMigrations(dbHandle.db);

    const tablesRes = await sql<{ name: string }>`
      SELECT name FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'kysely_%'
      ORDER BY name
    `.execute(dbHandle.db);

    const tableNames = tablesRes.rows.map((r) => r.name);
    expect(tableNames).toEqual(EXPECTED_TABLES);

    const fkRes = await sql<{ foreign_keys: number }>`PRAGMA foreign_keys`.execute(dbHandle.db);
    expect(fkRes.rows[0]?.foreign_keys).toBe(1);
  });

  it('serves GET /api/v1/health with CSP default-src self', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const app = await buildApp({ config, dbHandle });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(res.statusCode).toBe(200);
    const parsed = HealthResponseSchema.parse(res.json());
    expect(parsed).toEqual({
      status: 'ok',
      version: APP_VERSION,
      dbDialect: 'sqlite',
      authMode: 'single-user',
    });

    const csp = res.headers['content-security-policy'];
    expect(csp).toContain("default-src 'self'");

    const specRes = await app.inject({ method: 'GET', url: '/api/v1/openapi.json' });
    expect(specRes.statusCode).toBe(200);
    const spec = specRes.json() as { openapi: string; info: { version: string }; paths: Record<string, unknown> };
    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.version).toBe(APP_VERSION);
    expect(spec.paths['/projects/{projectId}/automation/ingest']).toBeDefined();
    await app.close();
  });

  it('stores, reads, deletes files and blocks path traversal in LocalDiskStorage', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-storage-'));
    tempDirs.push(dir);
    const storage = new LocalDiskStorage(dir);

    await storage.put('attachments/hello.txt', Buffer.from('hello world', 'utf8'));
    expect(await storage.exists('attachments/hello.txt')).toBe(true);
    const data = await storage.get('attachments/hello.txt');
    expect(data.toString('utf8')).toBe('hello world');

    await storage.delete('attachments/hello.txt');
    expect(await storage.exists('attachments/hello.txt')).toBe(false);

    await expect(storage.put('../escape.txt', Buffer.from('nope'))).rejects.toThrow(
      /Path traversal/,
    );
  });
});
