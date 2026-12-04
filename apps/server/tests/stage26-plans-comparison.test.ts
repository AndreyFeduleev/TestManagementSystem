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

describe('Stage 26: Test Plans (Milestones) & Run Comparison Diff', () => {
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

  async function setupApp() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage26-'));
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

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@stage26.local',
        password: 'Password123!',
        displayName: 'Admin User',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'TP', name: 'Test Plans Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    return { app, adminCookie, projectId };
  }

  it('supports Test Plan CRUD, run attachment, aggregated progress, and safe plan deletion', async () => {
    const { app, adminCookie, projectId } = await setupApp();

    // Create 2 items
    const item1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Auth login' },
    });
    const item2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Checkout' },
    });
    const item1Id = (item1Res.json() as { item: { id: string } }).item.id;
    const item2Id = (item2Res.json() as { item: { id: string } }).item.id;

    // Create plan
    const planRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/plans`,
      headers: { cookie: adminCookie },
      payload: {
        title: 'Release v0.8.0',
        description: 'Web + Mobile regression',
        dueDate: '2026-12-20',
      },
    });
    expect(planRes.statusCode).toBe(201);
    const planId = (planRes.json() as { plan: { id: string } }).plan.id;

    // Create 2 runs attached to the plan
    const run1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Web Regression', planId, itemIds: [item1Id, item2Id] },
    });
    const run1 = run1Res.json() as { run: { id: string; planId: string }; items: Array<{ id: string }> };
    expect(run1.run.planId).toBe(planId);

    const run2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Mobile Regression', planId, itemIds: [item1Id] },
    });
    const run2 = run2Res.json() as { run: { id: string }; items: Array<{ id: string }> };

    // Mark 2 passed, 1 failed across the 2 runs (total = 3)
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${run1.items[0]!.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'passed' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${run1.items[1]!.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'failed' },
    });
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${run2.items[0]!.id}`,
      headers: { cookie: adminCookie },
      payload: { status: 'passed' },
    });

    // List plans & verify aggregated metrics
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/plans`,
      headers: { cookie: adminCookie },
    });
    expect(listRes.statusCode).toBe(200);
    const plans = (listRes.json() as { plans: Array<Record<string, unknown>> }).plans;
    expect(plans).toHaveLength(1);
    expect(plans[0]?.runCount).toBe(2);
    expect(plans[0]?.openRunCount).toBe(2);
    expect(plans[0]?.passRatePct).toBe(67);
    expect(plans[0]?.progressPct).toBe(100);

    // Complete plan
    const patchPlanRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/plans/${planId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'completed' },
    });
    expect(patchPlanRes.statusCode).toBe(200);
    expect((patchPlanRes.json() as { plan: { status: string } }).plan.status).toBe('completed');

    // Delete plan -> runs remain with planId = null
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/plans/${planId}`,
      headers: { cookie: adminCookie },
    });
    expect(delRes.statusCode).toBe(200);

    const run1Check = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${run1.run.id}`,
      headers: { cookie: adminCookie },
    });
    expect(run1Check.statusCode).toBe(200);
    expect((run1Check.json() as { run: { planId: string | null } }).run.planId).toBeNull();
  });

  it('compares two runs and classifies regressions, fixed, added, removed, and unchanged items', async () => {
    const { app, adminCookie, projectId } = await setupApp();

    const createItem = async (title: string) => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/items`,
        headers: { cookie: adminCookie },
        payload: { kind: 'case', title },
      });
      return (res.json() as { item: { id: string } }).item.id;
    };

    const idReg = await createItem('Regression case');
    const idFix = await createItem('Fixed case');
    const idSame = await createItem('Unchanged case');
    const idRemoved = await createItem('Removed case');
    const idAdded = await createItem('Added case');

    const baseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Base Run', itemIds: [idReg, idFix, idSame, idRemoved] },
    });
    const baseData = baseRes.json() as {
      run: { id: string };
      items: Array<{ id: string; testItemId: string }>;
    };

    const targetRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Target Run', itemIds: [idReg, idFix, idSame, idAdded] },
    });
    const targetData = targetRes.json() as {
      run: { id: string };
      items: Array<{ id: string; testItemId: string }>;
    };

    const setStatus = async (runItemId: string, status: string) => {
      await app.inject({
        method: 'PATCH',
        url: `/api/v1/run-items/${runItemId}`,
        headers: { cookie: adminCookie },
        payload: { status },
      });
    };

    const findRi = (items: Array<{ id: string; testItemId: string }>, tid: string) =>
      items.find((i) => i.testItemId === tid)!.id;

    // Base: reg=passed, fix=failed, same=passed, removed=passed
    await setStatus(findRi(baseData.items, idReg), 'passed');
    await setStatus(findRi(baseData.items, idFix), 'failed');
    await setStatus(findRi(baseData.items, idSame), 'passed');
    await setStatus(findRi(baseData.items, idRemoved), 'passed');

    // Target: reg=failed (regression), fix=passed (fixed), same=passed (unchanged), added=passed (added)
    await setStatus(findRi(targetData.items, idReg), 'failed');
    await setStatus(findRi(targetData.items, idFix), 'passed');
    await setStatus(findRi(targetData.items, idSame), 'passed');
    await setStatus(findRi(targetData.items, idAdded), 'passed');

    const cmpRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/runs/compare?baseRunId=${baseData.run.id}&targetRunId=${targetData.run.id}`,
      headers: { cookie: adminCookie },
    });
    expect(cmpRes.statusCode).toBe(200);
    const cmp = cmpRes.json() as {
      summary: {
        total: number;
        regressions: number;
        fixed: number;
        added: number;
        removed: number;
        changed: number;
        unchanged: number;
      };
      entries: Array<{ testItemId: string; category: string }>;
    };

    expect(cmp.summary).toEqual({
      total: 5,
      regressions: 1,
      fixed: 1,
      added: 1,
      removed: 1,
      changed: 0,
      unchanged: 1,
    });
    expect(cmp.entries[0]?.category).toBe('regression');
    expect(cmp.entries.find((e) => e.testItemId === idFix)?.category).toBe('fixed');
    expect(cmp.entries.find((e) => e.testItemId === idAdded)?.category).toBe('added');
    expect(cmp.entries.find((e) => e.testItemId === idRemoved)?.category).toBe('removed');
    expect(cmp.entries.find((e) => e.testItemId === idSame)?.category).toBe('unchanged');
  });
});
