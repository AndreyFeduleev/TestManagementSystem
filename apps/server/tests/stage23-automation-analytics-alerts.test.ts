import fs from 'node:fs/promises';
import http from 'node:http';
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

describe('Stage 23: CI Analytics, Flaky Detector, Case History & Alert Webhooks', () => {
  const handles: DbHandle[] = [];
  const tempDirs: string[] = [];
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) {
        await new Promise<void>((resolve) => s.close(() => resolve()));
      }
    }
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function setupApp(extraEnv: Record<string, string> = {}) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage23-'));
    tempDirs.push(dir);
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      ATTACHMENTS_DIR: dir,
      ...extraEnv,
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
        email: 'admin@stage23.local',
        password: 'Password123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'tester@stage23.local',
        password: 'Password123!',
        displayName: 'Tester',
        role: 'tester',
      },
    });
    const testerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@stage23.local', password: 'Password123!' },
    });
    const testerCookie = extractCookie(testerLogin.headers['set-cookie']);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'ANL', name: 'Analytics Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    const item1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Flaky login', priority: 'high' },
    });
    const item1Id = (item1Res.json() as { item: { id: string } }).item.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Stable healthcheck', priority: 'low' },
    });

    const tokenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'CI Token' },
    });
    const token = (tokenRes.json() as { plainTextToken: string }).plainTextToken;

    return { app, adminCookie, testerCookie, projectId, item1Id, token };
  }

  it('computes pass-rate trend, detects flaky tests, and returns case CI history', async () => {
    const { app, adminCookie, projectId, item1Id, token } = await setupApp();

    // Run 1: ANL-1 fails, ANL-2 passes
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'github',
        branch: 'main',
        title: 'Run #1',
        durationMs: 1000,
        results: [
          { title: '[ANL-1] Flaky login', status: 'failed', errorMessage: 'Timeout' },
          { title: '[ANL-2] Stable healthcheck', status: 'passed' },
        ],
      },
    });

    // Run 2: ANL-1 passes (with retry -> flaky), ANL-2 passes
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'github',
        branch: 'main',
        title: 'Run #2',
        durationMs: 2000,
        results: [
          { title: '[ANL-1] Flaky login', status: 'flaky', retryCount: 1 },
          { title: '[ANL-2] Stable healthcheck', status: 'passed' },
        ],
      },
    });

    // Run 3 on feature branch: ANL-1 fails again
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'gitlab',
        branch: 'feature/auth',
        title: 'Run #3',
        durationMs: 1500,
        results: [
          { title: '[ANL-1] Flaky login', status: 'failed', errorMessage: '502 Bad Gateway' },
          { title: '[ANL-2] Stable healthcheck', status: 'passed' },
        ],
      },
    });

    const analyticsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/automation/analytics`,
      headers: { cookie: adminCookie },
    });
    expect(analyticsRes.statusCode).toBe(200);
    const analytics = analyticsRes.json() as {
      summary: {
        totalRuns: number;
        avgPassRatePct: number;
        avgDurationMs: number;
        failedRunsCount: number;
        flakyTestsCount: number;
      };
      trend: Array<{ title: string; passRatePct: number }>;
      flakyTests: Array<{
        matchedCode: string | null;
        flipCount: number;
        flakyCount: number;
        totalRetries: number;
      }>;
    };

    expect(analytics.summary.totalRuns).toBe(3);
    expect(analytics.summary.failedRunsCount).toBe(2);
    expect(analytics.summary.flakyTestsCount).toBe(1);
    expect(analytics.summary.avgDurationMs).toBe(1500);
    expect(analytics.trend.map((p) => p.title)).toEqual(['Run #1', 'Run #2', 'Run #3']);
    expect(analytics.flakyTests).toHaveLength(1);
    expect(analytics.flakyTests[0]?.matchedCode).toBe('ANL-1');
    expect(analytics.flakyTests[0]?.flipCount).toBe(2);
    expect(analytics.flakyTests[0]?.flakyCount).toBe(1);
    expect(analytics.flakyTests[0]?.totalRetries).toBe(1);

    // Branch filter narrows trend
    const branchRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/automation/analytics?branch=main`,
      headers: { cookie: adminCookie },
    });
    expect(branchRes.statusCode).toBe(200);
    expect((branchRes.json() as { summary: { totalRuns: number } }).summary.totalRuns).toBe(2);

    // Item CI history
    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${item1Id}/automation-history`,
      headers: { cookie: adminCookie },
    });
    expect(historyRes.statusCode).toBe(200);
    const history = (historyRes.json() as { history: Array<{ runTitle: string; status: string }> })
      .history;
    expect(history).toHaveLength(3);
    expect(history[0]?.runTitle).toBe('Run #3');
    expect(history[0]?.status).toBe('failed');
  });

  it('enforces RBAC & SSRF guard on alert webhooks and dispatches alerts on failed runs', async () => {
    const received: Array<{ path: string; body: unknown }> = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        received.push({
          path: req.url || '/',
          body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    servers.push(server);
    const addr = server.address() as { port: number };
    const mockBase = `http://127.0.0.1:${addr.port}`;

    const { app, adminCookie, testerCookie, projectId, token } = await setupApp({
      INTEGRATION_ALLOWED_HOSTS: '127.0.0.1',
    });

    // Tester cannot manage alerts
    const forbiddenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      headers: { cookie: testerCookie },
      payload: {
        name: 'Blocked',
        channel: 'generic',
        targetUrl: `${mockBase}/hook`,
      },
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // SSRF allowlist blocks disallowed host
    const ssrfRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      headers: { cookie: adminCookie },
      payload: {
        name: 'Bad Host',
        channel: 'slack',
        targetUrl: 'https://evil.example.com/hook',
      },
    });
    expect(ssrfRes.statusCode).toBe(400);

    // Create Slack webhook for main branch + Generic webhook for all branches
    const slackRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      headers: { cookie: adminCookie },
      payload: {
        name: 'Slack Main',
        channel: 'slack',
        targetUrl: `${mockBase}/slack`,
        triggerOnFailure: true,
        branchFilter: 'main',
      },
    });
    expect(slackRes.statusCode).toBe(201);
    const slackId = (slackRes.json() as { alert: { id: string } }).alert.id;

    const genericRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      headers: { cookie: adminCookie },
      payload: {
        name: 'Generic All',
        channel: 'generic',
        targetUrl: `${mockBase}/generic`,
        triggerOnFailure: false,
        minPassRatePct: 80,
      },
    });
    expect(genericRes.statusCode).toBe(201);

    // Test button sends synthetic payload
    const testRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts/${slackId}/test`,
      headers: { cookie: adminCookie },
    });
    expect(testRes.statusCode).toBe(200);
    expect((testRes.json() as { ok: boolean }).ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]?.path).toBe('/slack');
    expect((received[0]?.body as { text: string }).text).toContain('Test Alert Verification');

    // Ingest a failed run on branch=dev (50% pass rate): Slack Main skipped due to branchFilter=main, Generic All fires due to minPassRatePct=80
    received.length = 0;
    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'github',
        branch: 'dev',
        title: 'Dev E2E',
        results: [
          { title: '[ANL-1] Flaky login', status: 'failed' },
          { title: '[ANL-2] Stable healthcheck', status: 'passed' },
        ],
      },
    });
    expect(ingestRes.statusCode).toBe(201);
    expect(received).toHaveLength(1);
    expect(received[0]?.path).toBe('/generic');
    expect((received[0]?.body as { event: string; passRatePct: number }).event).toBe(
      'automation.alert',
    );
    expect((received[0]?.body as { passRatePct: number }).passRatePct).toBe(50);

    // Disable & delete Slack webhook
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projectId}/automation/alerts/${slackId}`,
      headers: { cookie: adminCookie },
      payload: { isEnabled: false },
    });
    expect(patchRes.statusCode).toBe(200);
    expect((patchRes.json() as { alert: { isEnabled: boolean } }).alert.isEnabled).toBe(false);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/automation/alerts/${slackId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);
  });
});
