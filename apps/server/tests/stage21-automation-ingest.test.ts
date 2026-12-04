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

describe('Stage 21: Playwright Automation Ingest & Project API Tokens', () => {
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

  async function setupMultiUserApp() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage21-'));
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

    // Setup admin
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@stage21.local',
        password: 'Password123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    // Create tester & viewer
    const testerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'tester@stage21.local',
        password: 'Password123!',
        displayName: 'Tester',
        role: 'tester',
      },
    });
    const testerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@stage21.local', password: 'Password123!' },
    });
    const testerCookie = extractCookie(testerLogin.headers['set-cookie']);

    const viewerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'viewer@stage21.local',
        password: 'Password123!',
        displayName: 'Viewer',
        role: 'viewer',
      },
    });
    const viewerId = viewerRes.json().user.id as string;
    const viewerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'viewer@stage21.local', password: 'Password123!' },
    });
    const viewerCookie = extractCookie(viewerLogin.headers['set-cookie']);
    expect(testerRes.statusCode).toBe(201);

    return { app, dbHandle, adminCookie, testerCookie, viewerCookie, viewerId };
  }

  it('enforces RBAC on API token CRUD and rejects cross-project, revoked, and expired tokens', async () => {
    const { app, dbHandle, adminCookie, testerCookie, viewerCookie } = await setupMultiUserApp();

    const p1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'MOB', name: 'Mobile App' },
    });
    const p1Id = p1Res.json().project.id as string;

    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'WEB', name: 'Web App' },
    });
    const p2Id = p2Res.json().project.id as string;

    // Tester and viewer cannot create or list API tokens (403)
    const testerCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: testerCookie },
      payload: { name: 'CI Token' },
    });
    expect(testerCreate.statusCode).toBe(403);

    const viewerList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: viewerCookie },
    });
    expect(viewerList.statusCode).toBe(403);

    // Admin creates token for Project 1
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'GitHub Actions' },
    });
    expect(createRes.statusCode).toBe(201);
    const { token, plainTextToken } = createRes.json() as {
      token: { id: string; tokenPrefix: string };
      plainTextToken: string;
    };
    expect(plainTextToken.startsWith('tf_')).toBe(true);
    expect(token.tokenPrefix).toBe(plainTextToken.slice(0, 12));

    // List tokens does NOT leak raw plainTextToken
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: adminCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().tokens).toHaveLength(1);
    expect(JSON.stringify(listRes.json())).not.toContain(plainTextToken);

    // Cross-project token rejected with 401
    const crossIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/automation/ingest`,
      headers: { authorization: `Bearer ${plainTextToken}` },
      payload: {
        ciProvider: 'github',
        results: [{ title: 'Smoke', status: 'passed', durationMs: 100 }],
      },
    });
    expect(crossIngest.statusCode).toBe(401);

    // Revoke token -> rejected with 401
    const revokeRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${p1Id}/api-tokens/${token.id}`,
      headers: { cookie: adminCookie },
    });
    expect(revokeRes.statusCode).toBe(200);

    const revokedIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/automation/ingest`,
      headers: { authorization: `Bearer ${plainTextToken}` },
      payload: {
        ciProvider: 'github',
        results: [{ title: 'Smoke', status: 'passed', durationMs: 100 }],
      },
    });
    expect(revokedIngest.statusCode).toBe(401);

    // Expired token -> rejected with 401
    const expCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'Expired Token', expiresInDays: 1 },
    });
    const expTokenId = expCreate.json().token.id as string;
    const expRaw = expCreate.json().plainTextToken as string;
    await dbHandle.db
      .updateTable('project_api_tokens')
      .set({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .where('id', '=', expTokenId)
      .execute();

    const expiredIngest = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/automation/ingest`,
      headers: { authorization: `Bearer ${expRaw}` },
      payload: {
        ciProvider: 'github',
        results: [{ title: 'Smoke', status: 'passed', durationMs: 100 }],
      },
    });
    expect(expiredIngest.statusCode).toBe(401);

    await app.close();
  });

  it('ingests native Playwright JSON report with [CODE]/@CODE matching, ANSI stripping, screenshots, and viewer isolation', async () => {
    const { app, adminCookie, viewerCookie, viewerId } = await setupMultiUserApp();

    const p1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'MOB', name: 'Mobile App' },
    });
    const p1Id = p1Res.json().project.id as string;

    // Create 2 manual items (MOB-1 and MOB-2)
    const item1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Login flow', priority: 'high' },
    });
    const item1Id = item1Res.json().item.id as string;

    const item2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Checkout flow', priority: 'critical' },
    });
    const item2Id = item2Res.json().item.id as string;

    const tokenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'Playwright CI' },
    });
    const plainTextToken = tokenRes.json().plainTextToken as string;

    const playwrightReport = {
      stats: {
        startTime: '2026-12-04T12:00:00.000Z',
        duration: 4520.4,
      },
      suites: [
        {
          title: 'auth.spec.ts',
          file: 'tests/auth.spec.ts',
          specs: [
            {
              title: '[MOB-1] User can sign in',
              file: 'tests/auth.spec.ts',
              tags: [],
              tests: [
                {
                  projectName: 'chromium',
                  status: 'expected',
                  results: [{ status: 'passed', duration: 1200 }],
                },
              ],
            },
            {
              title: 'Checkout payment',
              file: 'tests/checkout.spec.ts',
              tags: ['@MOB-2', '@smoke'],
              tests: [
                {
                  projectName: 'chromium',
                  status: 'unexpected',
                  results: [
                    { status: 'failed', duration: 900 },
                    {
                      status: 'failed',
                      duration: 1100,
                      error: {
                        message: '\u001b[31mExpected 200, received 500\u001b[39m',
                        stack: '\u001b[31mError: Expected 200\n    at tests/checkout.spec.ts:14:5\u001b[39m',
                      },
                      attachments: [
                        {
                          name: 'screenshot.png',
                          contentType: 'image/png',
                          body: PNG_1X1_BASE64,
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          title: 'flaky-and-skipped.spec.ts',
          specs: [
            {
              title: 'Unmatched flaky test',
              tests: [
                {
                  projectName: 'webkit',
                  status: 'flaky',
                  results: [
                    { status: 'failed', duration: 400 },
                    { status: 'passed', duration: 350 },
                  ],
                },
              ],
            },
            {
              title: 'Skipped feature',
              tests: [
                {
                  projectName: 'firefox',
                  status: 'skipped',
                  results: [{ status: 'skipped', duration: 0 }],
                },
              ],
            },
          ],
        },
      ],
    };

    const ingestRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/automation/ingest`,
      headers: { authorization: `Bearer ${plainTextToken}` },
      payload: {
        ciProvider: 'github',
        branch: 'main',
        commitSha: 'abc123def',
        buildNumber: '42',
        buildUrl: 'https://github.com/org/repo/actions/runs/42',
        autoMarkAutomated: true,
        playwrightReport,
      },
    });

    expect(ingestRes.statusCode).toBe(201);
    const body = ingestRes.json();
    expect(body.run.status).toBe('failed');
    expect(body.run.totalCount).toBe(4);
    expect(body.run.passedCount).toBe(1);
    expect(body.run.failedCount).toBe(1);
    expect(body.run.flakyCount).toBe(1);
    expect(body.run.skippedCount).toBe(1);
    expect(body.run.matchedCount).toBe(2);
    expect(body.matchedCodes).toEqual(expect.arrayContaining(['MOB-1', 'MOB-2']));
    expect(body.unmatchedCount).toBe(2);

    // Verify autoMarkAutomated updated MOB-1 and MOB-2
    const item1After = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${item1Id}`,
      headers: { cookie: adminCookie },
    });
    expect(item1After.json().item.automationStatus).toBe('automated');

    const item2After = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${item2Id}`,
      headers: { cookie: adminCookie },
    });
    expect(item2After.json().item.automationStatus).toBe('automated');

    // Verify detail endpoint, ANSI stripping, and screenshot attachment
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/automation/runs/${body.run.id}`,
      headers: { cookie: adminCookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detailRun = detailRes.json().run;
    expect(detailRun.results).toHaveLength(4);

    const failedResult = detailRun.results.find(
      (r: { matchedCode: string | null }) => r.matchedCode === 'MOB-2',
    );
    expect(failedResult.status).toBe('failed');
    expect(failedResult.retryCount).toBe(1);
    expect(failedResult.errorMessage).toBe('Expected 200, received 500');
    expect(failedResult.stackTrace).not.toContain('\u001b');
    expect(failedResult.attachments).toHaveLength(1);

    const attId = failedResult.attachments[0].id as string;

    // Viewer without project membership gets 403 on run & attachment
    const viewerRunsDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/automation/runs`,
      headers: { cookie: viewerCookie },
    });
    expect(viewerRunsDenied.statusCode).toBe(403);

    const viewerAttDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/automation/attachments/${attId}`,
      headers: { cookie: viewerCookie },
    });
    expect(viewerAttDenied.statusCode).toBe(403);

    // Assign viewer to project -> can read runs & download screenshot
    const assignRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${p1Id}/members`,
      headers: { cookie: adminCookie },
      payload: { userIds: [viewerId] },
    });
    expect(assignRes.statusCode).toBe(200);

    const viewerAttOk = await app.inject({
      method: 'GET',
      url: `/api/v1/automation/attachments/${attId}`,
      headers: { cookie: viewerCookie },
    });
    expect(viewerAttOk.statusCode).toBe(200);
    expect(viewerAttOk.headers['content-type']).toBe('image/png');
    expect(viewerAttOk.headers['x-content-type-options']).toBe('nosniff');

    await app.close();
  });

  it('validates buildUrl scheme and filters automation runs by branch, status, and ciProvider', async () => {
    const { app, adminCookie } = await setupMultiUserApp();

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'FLT', name: 'Filter Project' },
    });
    const projectId = pRes.json().project.id as string;

    const tokenRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/api-tokens`,
      headers: { cookie: adminCookie },
      payload: { name: 'Jenkins' },
    });
    const token = tokenRes.json().plainTextToken as string;

    // Unsafe buildUrl rejected with 400
    const badUrlRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'jenkins',
        buildUrl: 'javascript:alert(1)',
        results: [{ title: 'T1', status: 'passed', durationMs: 50 }],
      },
    });
    expect(badUrlRes.statusCode).toBe(400);

    // Ingest GitLab passed run on main
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { 'x-testfed-token': token },
      payload: {
        ciProvider: 'gitlab',
        branch: 'main',
        commitSha: '111aaa',
        buildUrl: 'https://gitlab.example.com/pipelines/10',
        results: [{ title: 'Smoke', status: 'passed', durationMs: 200 }],
      },
    });

    // Ingest Jenkins failed run on release/1.0
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        ciProvider: 'jenkins',
        branch: 'release/1.0',
        commitSha: '222bbb',
        buildUrl: 'https://jenkins.example.com/job/e2e/5',
        results: [{ title: 'Regression', status: 'failed', durationMs: 500 }],
      },
    });

    const filteredRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/automation/runs?branch=main&status=passed&ciProvider=gitlab`,
      headers: { cookie: adminCookie },
    });
    expect(filteredRes.statusCode).toBe(200);
    expect(filteredRes.json().runs).toHaveLength(1);
    expect(filteredRes.json().runs[0].ciProvider).toBe('gitlab');
    expect(filteredRes.json().runs[0].branch).toBe('main');

    await app.close();
  });
});
