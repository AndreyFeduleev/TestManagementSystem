import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

async function setupTestApp(fetchFn: typeof fetch) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage35-'));
  const dbPath = path.join(tmpDir, 'test.sqlite');
  const storageDir = path.join(tmpDir, 'storage');
  await fs.mkdir(storageDir, { recursive: true });

  const config = loadConfig({
    AUTH_MODE: 'multi-user',
    DATA_DIR: tmpDir,
    DB_PATH: dbPath,
    SQLITE_PATH: dbPath,
    DATABASE_URL: dbPath,
    STORAGE_DIR: storageDir,
    APP_SECRET: 'test-secret-key-32-chars-minimum!!',
    CORS_ORIGIN: 'http://localhost:5173',
  });
  const dbHandle = await createDatabase(config);
  await runMigrations(dbHandle.db);
  const storage = new LocalDiskStorage(storageDir);
  const app = await buildApp({ config, dbHandle, storage, fetchFn });

  const setupRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/setup',
    payload: {
      email: 'admin@example.com',
      displayName: 'Admin User',
      password: 'Password123!',
    },
  });
  expect(setupRes.statusCode, JSON.stringify(setupRes.json())).toBe(201);
  const cookie = extractCookie(setupRes.headers['set-cookie']);

  return {
    app,
    cookie,
    cleanup: async () => {
      await app.close();
      await dbHandle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    },
  };
}

describe('Stage 35: CI Trigger (GitLab CI & GitHub Actions)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    vi.unstubAllGlobals();
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('configures and triggers GitLab CI pipeline with environment variables', async () => {
    const capturedRequests: Array<{ url: string; method: string; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      capturedRequests.push({
        url: String(input),
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return new Response(
        JSON.stringify({ id: 98765, web_url: 'https://gitlab.corp.local/qa/e2e/-/pipelines/98765' }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    };
    vi.stubGlobal('fetch', mockFetch);

    const { app, cookie, cleanup } = await setupTestApp(mockFetch);
    cleanups.push(cleanup);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie },
      payload: { name: 'CI Trigger Project', key: 'CIT' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger`,
      headers: { cookie },
      payload: {
        provider: 'gitlab',
        baseUrl: 'https://gitlab.corp.local',
        repository: 'qa/e2e-tests',
        defaultRef: 'main',
        token: 'glptt-secret-token',
        environments: [
          { name: 'rc', label: 'Release Candidate', baseUrl: 'https://rc.app.local' },
          { name: 'prod', label: 'Production', baseUrl: 'https://app.local' },
        ],
      },
    });
    expect(putRes.statusCode).toBe(200);
    const saved = (putRes.json() as { config: { provider: string; hasToken: boolean } }).config;
    expect(saved.provider).toBe('gitlab');
    expect(saved.hasToken).toBe(true);

    const triggerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger/run`,
      headers: { cookie },
      payload: {
        environment: 'rc',
        linkedRunId: 'run-123',
        testIds: ['tc-1', 'tc-2'],
      },
    });
    expect(triggerRes.statusCode, JSON.stringify(triggerRes.json())).toBe(200);
    expect(triggerRes.json()).toEqual({
      provider: 'gitlab',
      environment: 'rc',
      ref: 'main',
      externalRunId: '98765',
      externalUrl: 'https://gitlab.corp.local/qa/e2e/-/pipelines/98765',
    });

    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]?.url).toBe(
      'https://gitlab.corp.local/api/v4/projects/qa%2Fe2e-tests/trigger/pipeline',
    );
    const params = new URLSearchParams(capturedRequests[0]?.body);
    expect(params.get('token')).toBe('glptt-secret-token');
    expect(params.get('ref')).toBe('main');
    expect(params.get('variables[TARGET_ENV]')).toBe('rc');
    expect(params.get('variables[TARGET_BASE_URL]')).toBe('https://rc.app.local');
    expect(params.get('variables[TMS_RUN_ID]')).toBe('run-123');
    expect(params.get('variables[TEST_IDS]')).toBe('tc-1,tc-2');
  });

  it('configures and triggers GitHub Actions workflow_dispatch', async () => {
    const capturedRequests: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      capturedRequests.push({
        url: String(input),
        headers: (init?.headers as Record<string, string>) ?? {},
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return new Response(null, { status: 204 });
    };
    vi.stubGlobal('fetch', mockFetch);

    const { app, cookie, cleanup } = await setupTestApp(mockFetch);
    cleanups.push(cleanup);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie },
      payload: { name: 'GH Trigger Project', key: 'GHT' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger`,
      headers: { cookie },
      payload: {
        provider: 'github',
        repository: 'octocat/e2e-suite',
        workflowId: 'tms-run.yml',
        defaultRef: 'main',
        token: 'ghp_secret_pat',
        environments: [{ name: 'demo', baseUrl: 'https://demo.example.com' }],
      },
    });
    expect(putRes.statusCode).toBe(200);

    const triggerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger/run`,
      headers: { cookie },
      payload: { environment: 'demo', ref: 'develop' },
    });
    expect(triggerRes.statusCode, JSON.stringify(triggerRes.json())).toBe(200);
    expect(triggerRes.json()).toEqual({
      provider: 'github',
      environment: 'demo',
      ref: 'develop',
      externalRunId: null,
      externalUrl: 'https://github.com/octocat/e2e-suite/actions/workflows/tms-run.yml',
    });

    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]?.url).toBe(
      'https://api.github.com/repos/octocat/e2e-suite/actions/workflows/tms-run.yml/dispatches',
    );
    expect(capturedRequests[0]?.headers.Authorization).toBe('Bearer ghp_secret_pat');
    expect(JSON.parse(capturedRequests[0]!.body)).toEqual({
      ref: 'develop',
      inputs: {
        target_env: 'demo',
        target_base_url: 'https://demo.example.com',
      },
    });

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger`,
      headers: { cookie },
    });
    expect(delRes.statusCode).toBe(200);

    const afterDelRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ci-trigger/run`,
      headers: { cookie },
      payload: { environment: 'demo' },
    });
    expect(afterDelRes.statusCode).toBe(404);
  });
});
