import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

interface CapturedWebhook {
  path: string;
  body: Record<string, unknown>;
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for webhook delivery');
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('Stage 34: Mattermost & Telegram alerts end-to-end delivery', () => {
  const handles: DbHandle[] = [];
  const servers: http.Server[] = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
    }
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('delivers test, run-closed, and CI-failure alerts to Mattermost and Telegram', async () => {
    const received: CapturedWebhook[] = [];
    const mockServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        received.push({
          path: req.url ?? '/',
          body: JSON.parse(raw) as Record<string, unknown>,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });
    servers.push(mockServer);

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const addr = mockServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Mock server failed to bind');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      INTEGRATION_ALLOWED_HOSTS: '127.0.0.1',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // Create project
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'ALRT', name: 'Alert Project' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    // 1. Create Mattermost alert
    const mmRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      payload: {
        name: 'QA Mattermost',
        channel: 'mattermost',
        targetUrl: `${baseUrl}/hooks/mm-test`,
        triggerOnFailure: true,
        triggerOnRunClosed: true,
        isEnabled: true,
      },
    });
    expect(mmRes.statusCode).toBe(201);
    const mmId = (mmRes.json() as { alert: { id: string } }).alert.id;

    // 2. Create Telegram alert (full mock URL + chat ID)
    const tgRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
      payload: {
        name: 'QA Telegram',
        channel: 'telegram',
        targetUrl: `${baseUrl}/bot123456:TESTTOKEN/sendMessage`,
        telegramChatId: '-100123456',
        triggerOnFailure: true,
        triggerOnRunClosed: true,
        isEnabled: true,
      },
    });
    expect(tgRes.statusCode).toBe(201);
    const tgId = (tgRes.json() as { alert: { id: string } }).alert.id;

    // 3. Test delivery for both
    const mmTest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts/${mmId}/test`,
    });
    expect(mmTest.statusCode).toBe(200);
    expect(mmTest.json()).toEqual({ ok: true });

    const tgTest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/alerts/${tgId}/test`,
    });
    expect(tgTest.statusCode).toBe(200);
    expect(tgTest.json()).toEqual({ ok: true });

    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      path: '/hooks/mm-test',
      body: { username: 'Testfed' },
    });
    expect(String(received[0]?.body.text)).toContain('[Testfed CI Alert]');
    expect(received[1]).toMatchObject({
      path: '/bot123456:TESTTOKEN/sendMessage',
      body: {
        chat_id: '-100123456',
        disable_web_page_preview: true,
      },
    });
    expect(String(received[1]?.body.text)).toContain('[Testfed CI Alert]');

    // Verify lastStatus === 'ok' in list
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/automation/alerts`,
    });
    expect(listRes.statusCode).toBe(200);
    const listed = (listRes.json() as { alerts: Array<{ id: string; lastStatus: string | null }> })
      .alerts;
    expect(listed.every((a) => a.lastStatus === 'ok')).toBe(true);

    // 4. Create & close a manual run -> triggers run.closed alerts
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'checklist',
        title: 'Smoke Check',
        priority: 'medium',
        checklistItems: [{ title: 'Step 1' }],
      },
    });
    expect(itemRes.statusCode).toBe(201);
    const itemId = (itemRes.json() as { item: { id: string } }).item.id;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Release 1.0 Smoke', itemIds: [itemId] },
    });
    expect(runRes.statusCode).toBe(201);
    const runId = (runRes.json() as { run: { id: string } }).run.id;

    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      payload: { status: 'closed' },
    });
    expect(closeRes.statusCode).toBe(200);

    await waitFor(() => received.length >= 4);
    const runClosedPayloads = received.slice(2, 4);
    expect(runClosedPayloads.some((r) => r.path === '/hooks/mm-test')).toBe(true);
    expect(runClosedPayloads.some((r) => r.path === '/bot123456:TESTTOKEN/sendMessage')).toBe(true);
    for (const p of runClosedPayloads) {
      expect(String(p.body.text)).toContain('[Testfed Run Closed]');
      expect(String(p.body.text)).toContain('Release 1.0 Smoke');
    }

    // 5. Ingest failed CI automation run -> triggers CI alert
    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      payload: {
        ciProvider: 'github',
        title: 'Nightly CI',
        branch: 'main',
        results: [
          {
            title: 'Login test',
            status: 'failed',
            durationMs: 500,
          },
        ],
      },
    });
    expect(ingestRes.statusCode).toBe(201);

    await waitFor(() => received.length >= 6);
    const ciPayloads = received.slice(4, 6);
    expect(ciPayloads.some((r) => r.path === '/hooks/mm-test')).toBe(true);
    expect(ciPayloads.some((r) => r.path === '/bot123456:TESTTOKEN/sendMessage')).toBe(true);
    for (const p of ciPayloads) {
      expect(String(p.body.text)).toContain('[Testfed CI Alert]');
      expect(String(p.body.text)).toContain('Nightly CI');
    }

    await app.close();
  });
});
