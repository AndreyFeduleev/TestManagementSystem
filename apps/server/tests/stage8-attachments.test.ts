import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { LocalDiskStorage } from '../src/storage/storageAdapter.js';

describe('Stage 8: Atomic Checklist SubItemPatch & Local-Disk Attachments', () => {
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

  it('merges concurrent subItemPatch requests atomically without overwriting each other', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'CHK', name: 'Checklist Race' },
    });
    const projectId = proj.json().project.id as string;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'checklist',
        title: '3-item Checklist',
        checklistItems: [
          { title: 'Item 1' },
          { title: 'Item 2' },
          { title: 'Item 3' },
        ],
      },
    });
    const cItems = itemRes.json().item.checklistItems as { id: string }[];

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Race Run', includeAllActive: true },
    });
    const runId = runRes.json().run.id as string;
    const runItemId = runRes.json().items[0].id as string;

    // Fire 3 concurrent subItemPatch requests simultaneously
    await Promise.all(
      cItems.map((ci) =>
        app.inject({
          method: 'PATCH',
          url: `/api/v1/run-items/${runItemId}`,
          payload: {
            subItemPatch: { itemId: ci.id, status: 'passed' },
          },
        }),
      ),
    );

    const after = await app.inject({ method: 'GET', url: `/api/v1/runs/${runId}` });
    const updatedItem = after.json().items[0];
    expect(updatedItem.itemResults).toHaveLength(3);
    expect(updatedItem.status).toBe('passed');
    expect(after.json().run.stats.passed).toBe(1);

    await app.close();
  });

  it('uploads, serves, and deletes PNG and TXT attachments safely and enforces MIME & size limits', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-att-'));
    tempDirs.push(dir);
    const storage = new LocalDiskStorage(dir);

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      ATTACHMENT_MAX_MB: '0.001', // ~1 KB
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, storage });

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'ATT', name: 'Attachments' },
    });
    const projectId = proj.json().project.id as string;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { kind: 'case', title: 'Screenshot Test' },
    });
    const itemId = itemRes.json().item.id as string;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Run', itemIds: [itemId] },
    });
    const runId = runRes.json().run.id as string;
    const runItemId = runRes.json().items[0].id as string;

    // 1. Upload PNG to run item
    const pngBytes = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    const upPng = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/attachments`,
      payload: {
        fileName: 'screen.png',
        mimeType: 'image/png',
        dataBase64: pngBytes.toString('base64'),
      },
    });
    expect(upPng.statusCode).toBe(201);
    const pngAttId = upPng.json().attachment.id as string;

    // Verify GET content headers (inline + nosniff)
    const getPng = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${pngAttId}/content`,
    });
    expect(getPng.statusCode).toBe(200);
    expect(getPng.headers['x-content-type-options']).toBe('nosniff');
    expect(getPng.headers['content-type']).toBe('image/png');
    expect(getPng.headers['content-disposition']).toContain('inline');
    expect(getPng.rawPayload).toEqual(pngBytes);

    // 2. Upload TXT log to test item
    const logBytes = Buffer.from('Error: connection refused\n', 'utf8');
    const upTxt = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${itemId}/attachments`,
      payload: {
        fileName: 'error.txt',
        mimeType: 'text/plain',
        dataBase64: logBytes.toString('base64'),
      },
    });
    expect(upTxt.statusCode).toBe(201);
    const txtAttId = upTxt.json().attachment.id as string;

    const getTxt = await app.inject({
      method: 'GET',
      url: `/api/v1/attachments/${txtAttId}/content`,
    });
    expect(getTxt.statusCode).toBe(200);
    expect(getTxt.headers['content-disposition']).toContain('attachment');
    expect(getTxt.body).toBe('Error: connection refused\n');

    // Hydrated in run and item detail
    const runDetail = await app.inject({ method: 'GET', url: `/api/v1/runs/${runId}` });
    expect(runDetail.json().items[0].attachments).toHaveLength(1);
    const itemDetail = await app.inject({ method: 'GET', url: `/api/v1/items/${itemId}` });
    expect(itemDetail.json().item.attachments).toHaveLength(1);

    // 3. Disallowed MIME type (SVG / HTML) returns 400
    const badMime = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/attachments`,
      payload: {
        fileName: 'xss.svg',
        mimeType: 'image/svg+xml',
        dataBase64: Buffer.from('<svg/>').toString('base64'),
      },
    });
    expect(badMime.statusCode).toBe(400);

    // 4. Oversized file returns 413
    const tooBig = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/attachments`,
      payload: {
        fileName: 'huge.txt',
        mimeType: 'text/plain',
        dataBase64: Buffer.alloc(2048, 65).toString('base64'),
      },
    });
    expect(tooBig.statusCode).toBe(413);

    // 5. Cannot delete attachment on a closed run; succeeds after reopening
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      payload: { status: 'closed' },
    });
    const delClosedRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/attachments/${pngAttId}`,
    });
    expect(delClosedRes.statusCode).toBe(400);

    await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      payload: { status: 'open' },
    });

    // 6. Delete attachment removes DB row & file on disk
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/attachments/${pngAttId}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(await storage.exists(`${projectId}/${pngAttId}.png`)).toBe(false);

    await app.close();
  });
});
