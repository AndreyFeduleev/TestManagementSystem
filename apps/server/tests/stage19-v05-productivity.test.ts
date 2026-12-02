import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

function parseZipEntries(zipBuf: Buffer): Map<string, Buffer> {
  const result = new Map<string, Buffer>();
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zipBuf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);
    result.set(name, zlib.inflateRawSync(compData));
    offset = dataStart + compSize;
  }
  return result;
}

describe('Stage 19: v0.5.0 Productivity (Bulk Actions, Rerun Failed, ZIP Backup)', () => {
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

  it('supports bulk item actions (move, set_priority, add_tags, trash) and rerun failed/blocked with issue link carryover', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // Setup admin & viewer
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@v05.local',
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
        email: 'viewer@v05.local',
        password: 'Password123!',
        displayName: 'Viewer',
        role: 'viewer',
      },
    });
    const viewerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'viewer@v05.local', password: 'Password123!' },
    });
    const viewerCookie = extractCookie(viewerLogin.headers['set-cookie']);

    // Create project, suites, items
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'PROD', name: 'Product' },
    });
    const projectId = projRes.json().project.id as string;

    const suiteARes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      headers: { cookie: adminCookie },
      payload: { title: 'Auth' },
    });
    const suiteAId = suiteARes.json().suite.id as string;

    const suiteBRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      headers: { cookie: adminCookie },
      payload: { title: 'Checkout' },
    });
    const suiteBId = suiteBRes.json().suite.id as string;

    const createItem = async (title: string) => {
      const r = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        headers: { cookie: adminCookie },
        payload: { title, kind: 'case', suiteId: suiteAId, tags: ['core'] },
      });
      return r.json().item.id as string;
    };

    const item1 = await createItem('Login works');
    const item2 = await createItem('Payment 3DS');
    const item3 = await createItem('Promo code');

    // Viewer cannot call bulk endpoint
    const viewerBulk = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items/bulk`,
      headers: { cookie: viewerCookie },
      payload: { itemIds: [item1], action: 'set_priority', priority: 'critical' },
    });
    expect(viewerBulk.statusCode).toBe(403);

    // Bulk move item2 & item3 to Checkout
    const moveRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items/bulk`,
      headers: { cookie: adminCookie },
      payload: { itemIds: [item2, item3], action: 'move', suiteId: suiteBId },
    });
    expect(moveRes.statusCode).toBe(200);
    expect(moveRes.json().affected).toBe(2);

    // Bulk set_priority + add_tags (preserving existing 'core' tag)
    const prioRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items/bulk`,
      headers: { cookie: adminCookie },
      payload: { itemIds: [item2, item3], action: 'set_priority', priority: 'critical' },
    });
    expect(prioRes.statusCode).toBe(200);

    const tagsRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items/bulk`,
      headers: { cookie: adminCookie },
      payload: { itemIds: [item2, item3], action: 'add_tags', tags: ['smoke', 'release'] },
    });
    expect(tagsRes.statusCode).toBe(200);

    const item2Detail = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${item2}`,
      headers: { cookie: adminCookie },
    });
    expect(item2Detail.json().item.suiteId).toBe(suiteBId);
    expect(item2Detail.json().item.priority).toBe('critical');
    expect(item2Detail.json().item.tags.sort()).toEqual(['core', 'release', 'smoke']);

    // Create run with all 3 items
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Release 1.0', includeAllActive: true },
    });
    expect(runRes.statusCode).toBe(201);
    const runId = runRes.json().run.id as string;
    const runItems = runRes.json().items as { id: string; testItemId: string }[];

    const ri1 = runItems.find((r) => r.testItemId === item1)!;
    const ri2 = runItems.find((r) => r.testItemId === item2)!;
    const ri3 = runItems.find((r) => r.testItemId === item3)!;

    // Mark item1 = passed, item2 = failed (+ link bug), item3 = blocked
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${ri1.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'passed' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${ri2.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'failed', actualResult: '500 from gateway' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${ri2.id}/issues`,
      headers: { cookie: adminCookie },
      payload: {
        provider: 'youtrack',
        externalKey: 'PROD-77',
        externalUrl: 'https://yt.local/issue/PROD-77',
      },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${ri3.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'blocked' },
    });

    // Trash item3 via bulk action to verify rerun handles deleted source item via snapshot fallback
    const trashRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items/bulk`,
      headers: { cookie: adminCookie },
      payload: { itemIds: [item3], action: 'trash' },
    });
    expect(trashRes.statusCode).toBe(200);
    expect(trashRes.json().affected).toBe(1);

    // Rerun failed + blocked
    const rerunRes = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${runId}/rerun`,
      headers: { cookie: adminCookie },
      payload: {},
    });
    expect(rerunRes.statusCode).toBe(201);
    const retestRun = rerunRes.json().run;
    const retestItems = rerunRes.json().items as {
      testItemId: string | null;
      status: string;
      snapshot: { code: string; title: string };
      issueLinks: { externalKey: string }[];
    }[];
    expect(retestRun.title).toBe('Release 1.0 (Retest)');
    expect(retestItems).toHaveLength(2);
    expect(retestItems.every((i) => i.status === 'untested')).toBe(true);
    const carriedBugItem = retestItems.find((i) => i.testItemId === item2)!;
    expect(carriedBugItem.issueLinks.map((l) => l.externalKey)).toEqual(['PROD-77']);
    const deletedFallbackItem = retestItems.find((i) => i.snapshot.title === 'Promo code')!;
    expect(deletedFallbackItem.testItemId).toBeNull();

    // Rerun on a run with 0 failed/blocked returns 400
    const emptyRerun = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${retestRun.id}/rerun`,
      headers: { cookie: adminCookie },
      payload: {},
    });
    expect(emptyRerun.statusCode).toBe(400);
  });

  it('creates a valid ZIP backup with tms.db, manifest.json, and uploads/ for admin and blocks non-admins with 403', async () => {
    const tmpDir = path.join(os.tmpdir(), `testfed-backup-test-${crypto.randomUUID()}`);
    tempDirs.push(tmpDir);
    await fs.mkdir(tmpDir, { recursive: true });

    const config = loadConfig({
      DATA_DIR: tmpDir,
      AUTH_MODE: 'multi-user',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@bk.local',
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
        email: 'lead@bk.local',
        password: 'Password123!',
        displayName: 'Lead',
        role: 'lead',
      },
    });
    const leadLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'lead@bk.local', password: 'Password123!' },
    });
    const leadCookie = extractCookie(leadLogin.headers['set-cookie']);

    // Non-admin gets 403
    const leadBackup = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/backup',
      headers: { cookie: leadCookie },
    });
    expect(leadBackup.statusCode).toBe(403);

    // Create project, item, and real uploaded attachment
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'BK', name: 'Backup Test' },
    });
    const projectId = projRes.json().project.id as string;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { title: 'Sample case', kind: 'case' },
    });
    const itemId = itemRes.json().item.id as string;

    const logContent = Buffer.from('sample error log line 1\n', 'utf8').toString('base64');
    const attRes = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${itemId}/attachments`,
      headers: { cookie: adminCookie },
      payload: {
        fileName: 'error.txt',
        mimeType: 'text/plain',
        dataBase64: logContent,
      },
    });
    expect(attRes.statusCode).toBe(201);

    // Download ZIP backup as admin
    const backupRes = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/backup',
      headers: { cookie: adminCookie },
    });
    expect(backupRes.statusCode).toBe(200);
    expect(backupRes.headers['content-type']).toBe('application/zip');

    const zipBuf = backupRes.rawPayload;
    expect(zipBuf.subarray(0, 4).toString('binary')).toBe('PK\x03\x04');

    const entries = parseZipEntries(zipBuf);
    expect(entries.has('manifest.json')).toBe(true);
    expect(entries.has('tms.db')).toBe(true);

    const uploadKeys = Array.from(entries.keys()).filter((k) => k.startsWith('uploads/'));
    expect(uploadKeys).toHaveLength(1);
    expect(entries.get(uploadKeys[0]!)?.toString('utf8')).toBe('sample error log line 1\n');

    const dbBytes = entries.get('tms.db')!;
    expect(dbBytes.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');

    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8')) as {
      app: string;
      dialect: string;
    };
    expect(manifest.app).toBe('Testfed');
    expect(manifest.dialect).toBe('sqlite');
  });
});
