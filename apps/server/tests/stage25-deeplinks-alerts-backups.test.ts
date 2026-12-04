import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { runScheduledBackupAndRotate } from '../src/services/backupService.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 25: Deep Links, Run-Close Alerts & Scheduled Backup Rotation', () => {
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

  async function setupApp(fetchFn?: typeof fetch) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage25-'));
    tempDirs.push(dir);
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      DATA_DIR: dir,
      ATTACHMENTS_DIR: dir,
      APP_BASE_URL: 'https://qa.testfed.local',
      INTEGRATION_ALLOWED_HOSTS: 'youtrack.example.com,hooks.example.com',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const storage = new LocalDiskStorage(dir);
    const app = await buildApp({ config, dbHandle, storage, trackerFetch: fetchFn });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@stage25.local',
        password: 'Password123!',
        displayName: 'Admin User',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);
    return { app, adminCookie, dbHandle, config, dir };
  }

  it('appends deep links to remote bug description once when APP_BASE_URL is configured', async () => {
    const sentPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/admin/projects')) {
        return new Response(JSON.stringify([{ id: '0-1', shortName: 'QA' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (url.includes('/api/issues')) {
        sentPayloads.push({ url, body });
        return new Response(
          JSON.stringify({
            id: 'yt-1',
            idReadable: 'QA-101',
            summary: String(body.summary ?? 'Bug'),
            customFields: [{ name: 'State', value: { name: 'Open' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const { app, adminCookie } = await setupApp(mockFetch);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'DL', name: 'Deep Link Project' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Login test' },
    });
    const testItemId = (itemRes.json() as { item: { id: string } }).item.id;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Deep Link Run', itemIds: [testItemId] },
    });
    const runData = runRes.json() as {
      run: { id: string };
      items: Array<{ id: string }>;
    };
    const runId = runData.run.id;
    const runItemId = runData.items[0]!.id;

    const intRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      headers: { cookie: adminCookie },
      payload: {
        provider: 'youtrack',
        name: 'YouTrack',
        baseUrl: 'https://youtrack.example.com',
        authType: 'bearer',
        credentials: 'perm:token-123',
        defaultProjectKey: 'QA',
      },
    });
    expect(intRes.statusCode).toBe(201);

    // 1. Without links in description -> backend appends both deep links
    const bug1 = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      headers: { cookie: adminCookie },
      payload: {
        title: 'Bug 1',
        description: 'Failure details',
      },
    });
    expect(bug1.statusCode).toBe(201);
    const desc1 = String(sentPayloads[0]?.body.description ?? '');
    expect(desc1).toContain(`https://qa.testfed.local/runs/${runId}?item=${runItemId}`);
    expect(desc1).toContain(
      `https://qa.testfed.local/projects/${projectId}/repository?item=${testItemId}`,
    );

    // 2. Already includes /runs/<runId> -> should NOT duplicate
    const prefilled = `Failure\n\nTestfed Run Result: https://qa.testfed.local/runs/${runId}?item=${runItemId}`;
    const bug2 = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      headers: { cookie: adminCookie },
      payload: {
        title: 'Bug 2',
        description: prefilled,
      },
    });
    expect(bug2.statusCode).toBe(201);
    const desc2 = String(sentPayloads[1]?.body.description ?? '');
    expect(desc2).toBe(prefilled);
  });

  it('dispatches run.closed webhook only when closing a run and skips on reopen', async () => {
    const webhookCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      webhookCalls.push({ url, body });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    const { app, adminCookie } = await setupApp(mockFetch);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'RC', name: 'Run Close Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    const alertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      headers: { cookie: adminCookie },
      payload: {
        name: 'Run Close Hook',
        channel: 'generic',
        targetUrl: 'https://hooks.example.com/run-closed',
        triggerOnFailure: false,
        triggerOnRunClosed: true,
        isEnabled: true,
      },
    });
    expect(alertRes.statusCode).toBe(201);
    expect((alertRes.json() as { alert: { triggerOnRunClosed: boolean } }).alert.triggerOnRunClosed).toBe(
      true,
    );

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Smoke test' },
    });
    const testItemId = (itemRes.json() as { item: { id: string } }).item.id;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Release Regression', itemIds: [testItemId] },
    });
    const runData = runRes.json() as { run: { id: string }; items: Array<{ id: string }> };
    const runId = runData.run.id;
    const runItemId = runData.items[0]!.id;

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${runItemId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'passed' },
    });

    // Close run -> triggers webhook
    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'closed' },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(webhookCalls).toHaveLength(1);
    expect(webhookCalls[0]?.body.event).toBe('run.closed');
    expect(webhookCalls[0]?.body.passRatePct).toBe(100);
    expect(webhookCalls[0]?.body.runUrl).toBe(`https://qa.testfed.local/runs/${runId}`);

    // Reopen run -> does NOT trigger webhook
    const reopenRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'open' },
    });
    expect(reopenRes.statusCode).toBe(200);
    expect(webhookCalls).toHaveLength(1);
  });

  it('creates scheduled backup archives and rotates older archives beyond retentionCount', async () => {
    const { dbHandle, config, dir } = await setupApp();
    const backupDir = path.join(dir, 'scheduled-backups');

    const baseTime = new Date('2026-12-04T10:00:00Z').getTime();
    const deletedAll: string[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await runScheduledBackupAndRotate(dbHandle, config, {
        backupDir,
        retentionCount: 2,
        now: new Date(baseTime + i * 2000),
      });
      deletedAll.push(...res.deletedFiles);
    }

    const remaining = (await fs.readdir(backupDir)).filter((f) => f.endsWith('.zip')).sort();
    expect(remaining).toHaveLength(2);
    expect(deletedAll).toHaveLength(2);
  });
});
