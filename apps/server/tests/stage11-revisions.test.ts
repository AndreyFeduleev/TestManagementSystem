import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 11: Test Item Revision History & Rollback', () => {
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
    return { app, dbHandle };
  }

  it('tracks case revisions on create/update and restores an earlier revision', async () => {
    const { app } = await setupApp();
    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'REV', name: 'Revisions Project' },
      });
      const projectId = pRes.json().project.id;

      const sRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/suites`,
        payload: { title: 'Checkout' },
      });
      const suiteId = sRes.json().suite.id;

      // v1 created
      const createRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        payload: {
          suiteId,
          kind: 'case',
          title: 'Pay with card v1',
          description: 'Initial description',
          priority: 'medium',
          status: 'draft',
          tags: ['smoke'],
          steps: [{ action: 'Enter card', expectedResult: 'Accepted' }],
        },
      });
      expect(createRes.statusCode).toBe(201);
      const itemId = createRes.json().item.id;

      // v2 updated
      const patch1 = await app.inject({
        method: 'PATCH',
        url: `/api/v1/items/${itemId}`,
        payload: {
          title: 'Pay with card v2',
          priority: 'high',
          tags: ['smoke', 'payments'],
          steps: [
            { action: 'Enter card', expectedResult: 'Accepted' },
            { action: 'Confirm 3DS', expectedResult: 'Success' },
          ],
        },
      });
      expect(patch1.statusCode).toBe(200);

      // v3 updated
      const patch2 = await app.inject({
        method: 'PATCH',
        url: `/api/v1/items/${itemId}`,
        payload: {
          title: 'Pay with card v3',
          status: 'active',
        },
      });
      expect(patch2.statusCode).toBe(200);

      const listRes = await app.inject({
        method: 'GET',
        url: `/api/v1/items/${itemId}/revisions`,
      });
      expect(listRes.statusCode).toBe(200);
      const revisions = listRes.json().revisions;
      expect(revisions).toHaveLength(3);
      expect(revisions.map((r: { version: number; changeType: string }) => [r.version, r.changeType])).toEqual([
        [3, 'updated'],
        [2, 'updated'],
        [1, 'created'],
      ]);

      const v1Id = revisions[2].id;
      const restoreRes = await app.inject({
        method: 'POST',
        url: `/api/v1/items/${itemId}/revisions/${v1Id}/restore`,
        payload: {},
      });
      expect(restoreRes.statusCode).toBe(200);
      expect(restoreRes.json().restoredFromVersion).toBe(1);
      expect(restoreRes.json().newVersion).toBe(4);
      expect(restoreRes.json().item.title).toBe('Pay with card v1');
      expect(restoreRes.json().item.priority).toBe('medium');
      expect(restoreRes.json().item.status).toBe('draft');
      expect(restoreRes.json().item.tags).toEqual(['smoke']);
      expect(restoreRes.json().item.steps).toHaveLength(1);

      const listAfter = await app.inject({
        method: 'GET',
        url: `/api/v1/items/${itemId}/revisions`,
      });
      expect(listAfter.json().revisions).toHaveLength(4);
      expect(listAfter.json().revisions[0].changeType).toBe('restored');
    } finally {
      await app.close();
    }
  });

  it('tracks checklist revisions, handles deleted suite fallback, blocks trashed restore, and baselines legacy items', async () => {
    const { app, dbHandle } = await setupApp();
    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'CHK', name: 'Checklist Revs' },
      });
      const projectId = pRes.json().project.id;

      const sRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/suites`,
        payload: { title: 'Temp Suite' },
      });
      const suiteId = sRes.json().suite.id;

      const clRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        payload: {
          suiteId,
          kind: 'checklist',
          title: 'Release checklist v1',
          checklistItems: [{ section: 'UI', title: 'Logo visible', expectedHint: null }],
        },
      });
      const clId = clRes.json().item.id;

      await app.inject({
        method: 'PATCH',
        url: `/api/v1/items/${clId}`,
        payload: {
          title: 'Release checklist v2',
          checklistItems: [
            { section: 'UI', title: 'Logo visible', expectedHint: null },
            { section: 'API', title: 'Health 200', expectedHint: null },
          ],
        },
      });

      // Delete the suite before restoring v1 -> should fall back to suiteId: null
      await app.inject({ method: 'DELETE', url: `/api/v1/suites/${suiteId}` });

      const revs = (await app.inject({ method: 'GET', url: `/api/v1/items/${clId}/revisions` })).json()
        .revisions;
      const v1Id = revs[1].id;

      const restoreRes = await app.inject({
        method: 'POST',
        url: `/api/v1/items/${clId}/revisions/${v1Id}/restore`,
        payload: {},
      });
      expect(restoreRes.statusCode).toBe(200);
      expect(restoreRes.json().item.suiteId).toBeNull();
      expect(restoreRes.json().item.title).toBe('Release checklist v1');
      expect(restoreRes.json().item.checklistItems).toHaveLength(1);

      // Trashed item cannot have revision restored
      await app.inject({ method: 'DELETE', url: `/api/v1/items/${clId}` });
      const trashedRestore = await app.inject({
        method: 'POST',
        url: `/api/v1/items/${clId}/revisions/${v1Id}/restore`,
        payload: {},
      });
      expect(trashedRestore.statusCode).toBe(400);

      // Legacy item with 0 revisions gets baseline v1 + v2 on first PATCH
      await dbHandle.db.deleteFrom('test_item_revisions').where('test_item_id', '=', clId).execute();
      await app.inject({ method: 'POST', url: `/api/v1/items/${clId}/restore` });
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/items/${clId}`,
        payload: { title: 'Release checklist vNext' },
      });
      const baselineRevs = (
        await app.inject({ method: 'GET', url: `/api/v1/items/${clId}/revisions` })
      ).json().revisions;
      expect(baselineRevs).toHaveLength(2);
      expect(baselineRevs[1].version).toBe(1);
      expect(baselineRevs[1].changeType).toBe('created');
      expect(baselineRevs[0].version).toBe(2);
      expect(baselineRevs[0].changeType).toBe('updated');
    } finally {
      await app.close();
    }
  });
});
