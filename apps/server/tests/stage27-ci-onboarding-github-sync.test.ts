import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { buildZip } from '../src/services/zipBuilder.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

function makeSamplePlaywrightReport(code: string, status: 'expected' | 'unexpected' = 'expected') {
  return {
    suites: [
      {
        title: 'auth.spec.ts',
        file: 'tests/auth.spec.ts',
        specs: [
          {
            title: `[${code}] User login flow`,
            tags: [],
            tests: [
              {
                projectName: 'chromium',
                status,
                results: [
                  {
                    status: status === 'expected' ? 'passed' : 'failed',
                    duration: 320,
                    retry: 0,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
}

describe('Stage 27: Simplified CI Onboarding & GitHub Actions Pull Sync', () => {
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

  async function setupApp(trackerFetch?: typeof fetch) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage27-'));
    tempDirs.push(dir);
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      DATA_DIR: dir,
      ATTACHMENTS_DIR: dir,
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const storage = new LocalDiskStorage(dir);
    const app = await buildApp({ config, dbHandle, storage, trackerFetch });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@stage27.local',
        password: 'Password123!',
        displayName: 'Admin User',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'CI', name: 'CI Onboarding Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'User login flow' },
    });

    return { app, adminCookie, projectId };
  }

  it('serves self-hosted uploader.mjs and accepts raw Playwright JSON directly via token or session', async () => {
    const { app, adminCookie, projectId } = await setupApp();

    // 1. Self-hosted uploader script
    const scriptRes = await app.inject({
      method: 'GET',
      url: '/api/v1/automation/uploader.mjs',
    });
    expect(scriptRes.statusCode).toBe(200);
    expect(scriptRes.headers['content-type']).toContain('javascript');
    expect(scriptRes.body).toContain('TESTFED_API_TOKEN');

    // 2. Create project API token
    const tokRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'GH Actions' },
    });
    expect(tokRes.statusCode).toBe(201);
    const plainTextToken = (tokRes.json() as { plainTextToken: string }).plainTextToken;

    // 3. Raw Playwright JSON ingest with Bearer token + query params
    const rawReport = makeSamplePlaywrightReport('CI-1', 'expected');
    const ingest1 = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest?ciProvider=github&branch=main&buildNumber=42`,
      headers: { authorization: `Bearer ${plainTextToken}` },
      payload: rawReport,
    });
    expect(ingest1.statusCode).toBe(201);
    const data1 = ingest1.json() as {
      run: { ciProvider: string; branch: string; buildNumber: string; matchedCount: number; passedCount: number };
    };
    expect(data1.run.ciProvider).toBe('github');
    expect(data1.run.branch).toBe('main');
    expect(data1.run.buildNumber).toBe('42');
    expect(data1.run.matchedCount).toBe(1);
    expect(data1.run.passedCount).toBe(1);

    // 4. Raw Playwright JSON ingest with browser session cookie (no token needed)
    const ingest2 = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest?title=Manual+Upload`,
      headers: { cookie: adminCookie },
      payload: rawReport,
    });
    expect(ingest2.statusCode).toBe(201);
    expect((ingest2.json() as { run: { title: string } }).run.title).toBe('Manual Upload');
  });

  it('syncs GitHub Actions runs (with ZIP artifact extraction & fallback) idempotently', async () => {
    const zipBuf = buildZip([
      {
        name: 'playwright-report.json',
        data: Buffer.from(JSON.stringify(makeSamplePlaywrightReport('CI-1', 'expected')), 'utf8'),
      },
    ]);

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (!url.includes('/artifacts') && url.includes('/actions/runs')) {
        return new Response(
          JSON.stringify({
            workflow_runs: [
              {
                id: 202,
                name: 'E2E Suite',
                display_title: 'fix: checkout',
                run_number: 12,
                head_branch: 'main',
                head_sha: 'bbbb222',
                html_url: 'https://github.com/acme/web/actions/runs/202',
                status: 'completed',
                conclusion: 'failure',
                artifacts_url: 'https://api.github.com/repos/acme/web/actions/runs/202/artifacts',
                run_started_at: '2026-12-05T10:00:00Z',
                updated_at: '2026-12-05T10:01:00Z',
              },
              {
                id: 201,
                name: 'E2E Suite',
                display_title: 'feat: login',
                run_number: 11,
                head_branch: 'main',
                head_sha: 'aaaa111',
                html_url: 'https://github.com/acme/web/actions/runs/201',
                status: 'completed',
                conclusion: 'success',
                artifacts_url: 'https://api.github.com/repos/acme/web/actions/runs/201/artifacts',
                run_started_at: '2026-12-05T09:00:00Z',
                updated_at: '2026-12-05T09:02:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/runs/201/artifacts')) {
        return new Response(
          JSON.stringify({
            artifacts: [
              {
                id: 1,
                name: 'playwright-report',
                expired: false,
                archive_download_url: 'https://api.github.com/artifacts/1/zip',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.includes('/runs/202/artifacts')) {
        return new Response(JSON.stringify({ artifacts: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/artifacts/1/zip')) {
        return new Response(new Uint8Array(zipBuf), {
          status: 200,
          headers: { 'Content-Type': 'application/zip' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const { app, adminCookie, projectId } = await setupApp(mockFetch);

    // Save GitHub sync config
    const saveRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projectId}/automation/github`,
      headers: { cookie: adminCookie },
      payload: {
        repoFullName: 'acme/web',
        artifactName: 'playwright-report',
        token: 'ghp_secret1234567890',
        autoMarkAutomated: true,
      },
    });
    expect(saveRes.statusCode).toBe(200);
    const saved = (saveRes.json() as { config: { hasToken: boolean; tokenPreview: string } }).config;
    expect(saved.hasToken).toBe(true);
    expect(saved.tokenPreview).toBe('ghp_se••••');
    expect(JSON.stringify(saveRes.json())).not.toContain('ghp_secret1234567890');

    // First sync -> imports 2 runs
    const sync1 = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/github/sync`,
      headers: { cookie: adminCookie },
      payload: { limit: 5 },
    });
    expect(sync1.statusCode).toBe(200);
    const s1 = sync1.json() as { syncedCount: number; skippedCount: number; runs: Array<{ matchedCount: number; status: string }> };
    expect(s1.syncedCount).toBe(2);
    expect(s1.skippedCount).toBe(0);
    expect(s1.runs[0]?.matchedCount).toBe(1);
    expect(s1.runs[0]?.status).toBe('passed');
    expect(s1.runs[1]?.status).toBe('failed');

    // Second sync -> idempotent (0 new, 2 skipped)
    const sync2 = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/github/sync`,
      headers: { cookie: adminCookie },
      payload: { limit: 5 },
    });
    expect(sync2.statusCode).toBe(200);
    const s2 = sync2.json() as { syncedCount: number; skippedCount: number };
    expect(s2.syncedCount).toBe(0);
    expect(s2.skippedCount).toBe(2);
  });
});
