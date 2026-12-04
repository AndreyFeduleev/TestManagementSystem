import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Stage 22: CI Automation Sync with Manual Test Runs (Option A)', () => {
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

  async function setupAppWithProjectAndRun() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage22-'));
    tempDirs.push(dir);
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      ATTACHMENTS_DIR: dir,
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const storage = new LocalDiskStorage(dir);
    const app = await buildApp({ config, dbHandle, storage });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@stage22.local',
        password: 'Password123!',
        displayName: 'Admin',
      },
    });
    const cookie = extractCookie(setupRes.headers['set-cookie']);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie },
      payload: { key: 'SYNC', name: 'Sync Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    // Create 3 items: SYNC-1, SYNC-2, SYNC-3
    const itemTitles = ['Login success', 'Checkout payment', 'Skipped profile'];
    for (const title of itemTitles) {
      await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        headers: { cookie },
        payload: { kind: 'case', title, priority: 'high' },
      });
    }

    // Create manual run containing all 3 items
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie },
      payload: { title: 'Release 1.0 Regression', includeAllActive: true },
    });
    const runDetail = runRes.json() as {
      run: { id: string };
      items: Array<{ id: string; snapshot: { code: string } }>;
    };

    const tokenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/api-tokens`,
      headers: { cookie },
      payload: { name: 'CI Token' },
    });
    const token = (tokenRes.json() as { plainTextToken: string }).plainTextToken;

    return { app, cookie, projectId, runId: runDetail.run.id, runItems: runDetail.items, token };
  }

  it('syncs untested items, aggregates matrix browsers (failed wins), and attaches lastAutomation', async () => {
    const { app, cookie, projectId, runId, token } = await setupAppWithProjectAndRun();

    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'github',
        branch: 'main',
        commitSha: 'abcdef1234567',
        buildNumber: '42',
        buildUrl: 'https://github.com/org/repo/actions/runs/42',
        linkedRunId: runId,
        results: [
          // SYNC-1 passes on Chromium and fails on Firefox -> failed must win
          {
            title: '[SYNC-1] Login (chromium)',
            projectName: 'chromium',
            status: 'passed',
            durationMs: 250,
          },
          {
            title: '[SYNC-1] Login (firefox)',
            projectName: 'firefox',
            status: 'failed',
            durationMs: 410,
            retryCount: 1,
            errorMessage: '\u001B[31mExpected 200, got 500\u001B[39m',
            stackTrace: 'at login.spec.ts:14:5',
            attachments: [
              { fileName: 'failure.png', mimeType: 'image/png', dataBase64: PNG_1X1_BASE64 },
            ],
          },
          {
            title: '[SYNC-2] Checkout',
            status: 'passed',
            durationMs: 300,
          },
          {
            title: '[SYNC-3] Profile',
            status: 'skipped',
            durationMs: 0,
          },
        ],
      },
    });

    expect(ingestRes.statusCode).toBe(201);
    const body = ingestRes.json() as {
      linkedRunSync?: {
        linkedRunId: string;
        updatedCount: number;
        skippedManualCount: number;
        skippedClosedRun: boolean;
      };
    };
    expect(body.linkedRunSync).toEqual({
      linkedRunId: runId,
      updatedCount: 3,
      skippedManualCount: 0,
      skippedClosedRun: false,
    });

    const getRun = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie },
    });
    expect(getRun.statusCode).toBe(200);
    const detail = getRun.json() as {
      run: { stats: { passed: number; failed: number; skipped: number; untested: number } };
      items: Array<{
        snapshot: { code: string };
        status: string;
        resultSource: string | null;
        actualResult: string | null;
        lastAutomation: {
          ciProvider: string;
          buildUrl: string | null;
          errorMessage: string | null;
          stackTrace: string | null;
          attachments: Array<{ fileName: string }>;
        } | null;
      }>;
    };

    expect(detail.run.stats.failed).toBe(1);
    expect(detail.run.stats.passed).toBe(1);
    expect(detail.run.stats.skipped).toBe(1);
    expect(detail.run.stats.untested).toBe(0);

    const sync1 = detail.items.find((i) => i.snapshot.code === 'SYNC-1')!;
    expect(sync1.status).toBe('failed');
    expect(sync1.resultSource).toBe('automation');
    expect(sync1.actualResult).toBe('Expected 200, got 500');
    expect(sync1.lastAutomation?.ciProvider).toBe('github');
    expect(sync1.lastAutomation?.buildUrl).toBe('https://github.com/org/repo/actions/runs/42');
    expect(sync1.lastAutomation?.stackTrace).toBe('at login.spec.ts:14:5');
    expect(sync1.lastAutomation?.attachments).toHaveLength(1);
    expect(sync1.lastAutomation?.attachments[0]?.fileName).toBe('failure.png');

    // HTML report includes Auto badge
    const reportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${runId}/report/html`,
      headers: { cookie },
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.body).toContain('Auto');
  });

  it('enforces Option A conflict rule: preserves manual status unless overwriteManual=true, and updates prior automation items', async () => {
    const { app, cookie, projectId, runId, runItems, token } = await setupAppWithProjectAndRun();

    const sync1Item = runItems.find((i) => i.snapshot.code === 'SYNC-1')!;
    const sync2Item = runItems.find((i) => i.snapshot.code === 'SYNC-2')!;

    // Tester manually marks SYNC-2 as blocked
    const manualPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${sync2Item.id}`,
      headers: { cookie },
      payload: { status: 'blocked', comment: 'Payment gateway down' },
    });
    expect(manualPatch.statusCode).toBe(200);

    // 1st CI run: SYNC-1 fails (was untested -> updated), SYNC-2 passes (was manual blocked -> skipped)
    const firstIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'gitlab',
        linkedRunId: runId,
        results: [
          { title: '[SYNC-1] Login', status: 'failed', errorMessage: 'First failure' },
          { title: '[SYNC-2] Checkout', status: 'passed' },
        ],
      },
    });
    expect(firstIngest.statusCode).toBe(201);
    expect((firstIngest.json() as { linkedRunSync: unknown }).linkedRunSync).toEqual({
      linkedRunId: runId,
      updatedCount: 1,
      skippedManualCount: 1,
      skippedClosedRun: false,
    });

    // Saving notes only on SYNC-1 keeps resultSource='automation'
    const noteOnlyRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${sync1Item.id}`,
      headers: { cookie },
      payload: { comment: 'Investigating CI flake' },
    });
    expect(noteOnlyRes.statusCode).toBe(200);
    expect((noteOnlyRes.json() as { runItem: { resultSource: string } }).runItem.resultSource).toBe(
      'automation',
    );

    // 2nd CI run: SYNC-1 now passes (previously automation -> updated to passed), SYNC-2 still manual -> skipped
    const secondIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'gitlab',
        linkedRunId: runId,
        results: [
          { title: '[SYNC-1] Login', status: 'passed' },
          { title: '[SYNC-2] Checkout', status: 'passed' },
        ],
      },
    });
    expect(secondIngest.statusCode).toBe(201);
    expect((secondIngest.json() as { linkedRunSync: unknown }).linkedRunSync).toEqual({
      linkedRunId: runId,
      updatedCount: 1,
      skippedManualCount: 1,
      skippedClosedRun: false,
    });

    // 3rd CI run with overwriteManual=true: SYNC-2 is overwritten to passed
    const overwriteIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'gitlab',
        linkedRunId: runId,
        overwriteManual: true,
        results: [{ title: '[SYNC-2] Checkout', status: 'passed' }],
      },
    });
    expect(overwriteIngest.statusCode).toBe(201);
    expect((overwriteIngest.json() as { linkedRunSync: unknown }).linkedRunSync).toEqual({
      linkedRunId: runId,
      updatedCount: 1,
      skippedManualCount: 0,
      skippedClosedRun: false,
    });

    // Tester manually changes SYNC-1 status -> resultSource flips to 'manual'
    const manualOverride = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${sync1Item.id}`,
      headers: { cookie },
      payload: { status: 'failed' },
    });
    expect(manualOverride.statusCode).toBe(200);
    expect((manualOverride.json() as { runItem: { resultSource: string } }).runItem.resultSource).toBe(
      'manual',
    );
  });

  it('does not modify run_items when linked test run is closed', async () => {
    const { app, cookie, projectId, runId, token } = await setupAppWithProjectAndRun();

    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie },
      payload: { status: 'closed' },
    });
    expect(closeRes.statusCode).toBe(200);

    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'generic',
        linkedRunId: runId,
        results: [{ title: '[SYNC-1] Login', status: 'passed' }],
      },
    });
    expect(ingestRes.statusCode).toBe(201);
    expect((ingestRes.json() as { linkedRunSync: unknown }).linkedRunSync).toEqual({
      linkedRunId: runId,
      updatedCount: 0,
      skippedManualCount: 0,
      skippedClosedRun: true,
    });
  });
});
