import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 9: JSON / Markdown export-import & HTML run report', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  async function setupApp() {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    return { app };
  }

  it('exports and imports JSON bundles (create & upsert) and exports Markdown', async () => {
    const { app } = await setupApp();
    try {
      const p1Res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'SRC', name: 'Source Project' },
      });
      expect(p1Res.statusCode).toBe(201);
      const p1Id = p1Res.json().project.id;

      const sRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/suites`,
        payload: { title: 'Auth' },
      });
      expect(sRes.statusCode).toBe(201);
      const suiteId = sRes.json().suite.id;

      const cRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/items`,
        payload: {
          suiteId,
          kind: 'case',
          title: 'Login with password',
          priority: 'high',
          status: 'active',
          tags: ['smoke', 'auth'],
          steps: [{ action: 'Enter credentials', expectedResult: 'Logged in' }],
        },
      });
      expect(cRes.statusCode).toBe(201);

      const clRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/items`,
        payload: {
          suiteId,
          kind: 'checklist',
          title: 'Smoke checklist',
          checklistItems: [
            { section: 'UI', title: 'Header visible', expectedHint: 'Logo & nav' },
          ],
        },
      });
      expect(clRes.statusCode).toBe(201);

      const jsonExportRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${p1Id}/export/json`,
      });
      expect(jsonExportRes.statusCode).toBe(200);
      const bundle = jsonExportRes.json();
      expect(bundle.format).toBe('testfed-json');
      expect(bundle.version).toBe(1);
      expect(bundle.items).toHaveLength(2);

      const mdRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${p1Id}/export/markdown`,
      });
      expect(mdRes.statusCode).toBe(200);
      expect(mdRes.headers['content-type']).toContain('text/markdown');
      expect(mdRes.body).toContain('# Source Project (SRC)');
      expect(mdRes.body).toContain('## Auth');
      expect(mdRes.body).toContain('- [ ] [UI] Header visible');

      const p2Res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'DST', name: 'Target Project' },
      });
      const p2Id = p2Res.json().project.id;

      const importCreateRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p2Id}/import/json`,
        payload: { mode: 'create', bundle },
      });
      expect(importCreateRes.statusCode).toBe(200);
      expect(importCreateRes.json()).toMatchObject({
        createdCases: 1,
        createdChecklists: 1,
        updatedItems: 0,
        createdSuites: 1,
      });

      const dstBundle = (
        await app.inject({ method: 'GET', url: `/api/v1/projects/${p2Id}/export/json` })
      ).json();
      dstBundle.items[0].title = 'Login with password (updated)';

      const importUpsertRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p2Id}/import/json`,
        payload: { mode: 'upsert', bundle: dstBundle },
      });
      expect(importUpsertRes.statusCode).toBe(200);
      expect(importUpsertRes.json()).toMatchObject({
        createdCases: 0,
        createdChecklists: 0,
        updatedItems: 2,
      });
    } finally {
      await app.close();
    }
  });

  it('generates self-contained XSS-safe HTML run report with zero external URLs', async () => {
    const { app } = await setupApp();
    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'RPT', name: 'Report <script>alert(1)</script>' },
      });
      const projectId = pRes.json().project.id;

      const itemRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        payload: {
          kind: 'case',
          title: 'XSS <img src=x onerror=alert(1)>',
          steps: [{ action: 'Step 1', expectedResult: 'Safe' }],
        },
      });
      const itemId = itemRes.json().item.id;

      const runRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/runs`,
        payload: {
          title: 'Release <script>bad()</script>',
          environment: 'staging',
          itemIds: [itemId],
        },
      });
      expect(runRes.statusCode).toBe(201);
      const runId = runRes.json().run.id;
      const runItemId = runRes.json().items[0].id;

      await app.inject({
        method: 'PATCH',
        url: `/api/v1/run-items/${runItemId}`,
        payload: {
          status: 'failed',
          actualResult: '<script>alert("actual")</script>',
          comment: 'Broken <b>here</b>',
        },
      });

      const reportRes = await app.inject({
        method: 'GET',
        url: `/api/v1/runs/${runId}/report/html`,
      });
      expect(reportRes.statusCode).toBe(200);
      expect(reportRes.headers['content-type']).toContain('text/html');
      const html = reportRes.body;

      expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
      expect(html).toContain('&lt;script&gt;alert(&quot;actual&quot;)&lt;/script&gt;');
      expect(html).not.toContain('<script>bad()</script>');
      expect(html).not.toContain('<script>alert("actual")</script>');
      expect(html).not.toContain('onclick=');
      expect(html).not.toMatch(/https?:\/\//i);

      const csp = String(reportRes.headers['content-security-policy'] ?? '');
      const nonceMatch = csp.match(/'nonce-([^']+)'/);
      expect(nonceMatch).not.toBeNull();
      expect(html).toContain(`<script nonce="${nonceMatch![1]}">`);
    } finally {
      await app.close();
    }
  });
});
