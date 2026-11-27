import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 6: Single-Service Static SPA Serving', () => {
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

  it('serves index.html for / and SPA routes with CSP, while returning 404 JSON for unknown /api routes', async () => {
    const distDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-web-dist-'));
    tempDirs.push(distDir);
    await fs.writeFile(
      path.join(distDir, 'index.html'),
      '<!doctype html><html><body><div id="root">Testfed</div></body></html>',
      'utf8',
    );

    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const app = await buildApp({ config, dbHandle, webDistDir: distDir });

    const rootRes = await app.inject({ method: 'GET', url: '/' });
    expect(rootRes.statusCode).toBe(200);
    expect(rootRes.headers['content-type']).toContain('text/html');
    expect(rootRes.headers['content-security-policy']).toContain("default-src 'self'");
    expect(rootRes.body).toContain('Testfed');

    const spaRes = await app.inject({
      method: 'GET',
      url: '/projects/123/repository',
    });
    expect(spaRes.statusCode).toBe(200);
    expect(spaRes.headers['content-type']).toContain('text/html');

    const api404 = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist' });
    expect(api404.statusCode).toBe(404);
    expect(api404.json()).toEqual({ error: 'Not found' });

    await app.close();
  });
});
