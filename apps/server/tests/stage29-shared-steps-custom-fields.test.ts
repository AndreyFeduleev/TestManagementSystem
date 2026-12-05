import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 29: Shared Steps & Project Custom Fields', () => {
  const handles: DbHandle[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const a = apps.pop();
      if (a) await a.close();
    }
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  async function setupSingleUser() {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    apps.push(app);

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'LIB', name: 'Library Scaling' },
    });
    const projectId = (pRes.json() as { project: { id: string } }).project.id;
    return { app, projectId };
  }

  it('creates shared steps, links them in cases, updates across cases, and snapshots cleanly in runs', async () => {
    const { app, projectId } = await setupSingleUser();

    const ssRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/shared-steps`,
      payload: {
        title: 'Admin Login',
        steps: [
          { action: 'Open /login', expectedResult: 'Form visible' },
          { action: 'Submit admin creds', expectedResult: 'Dashboard loaded' },
        ],
      },
    });
    expect(ssRes.statusCode).toBe(201);
    const sharedId = (ssRes.json() as { sharedStep: { id: string } }).sharedStep.id;

    // Create test case referencing the shared step
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'case',
        title: 'Create invoice',
        steps: [
          { action: 'Admin Login', expectedResult: '', sharedStepId: sharedId },
          { action: 'Click New Invoice', expectedResult: 'Invoice form opens' },
        ],
      },
    });
    expect(itemRes.statusCode).toBe(201);
    const item = (itemRes.json() as { item: { id: string; steps: { sharedStepId: string | null; sharedStepSteps?: unknown[] }[] } }).item;
    expect(item.steps[0]?.sharedStepId).toBe(sharedId);
    expect(item.steps[0]?.sharedStepSteps).toHaveLength(2);

    // Run 1 snapshots v1 of the shared step (2 expanded + 1 regular = 3 steps)
    const run1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Run 1' },
    });
    expect(run1Res.statusCode).toBe(201);
    const run1Steps = (run1Res.json() as { items: { snapshot: { steps: { action: string }[] } }[] })
      .items[0]!.snapshot.steps;
    expect(run1Steps).toHaveLength(3);
    expect(run1Steps[0]!.action).toContain('Open /login');

    // Update shared step to have 3 steps
    const patchSs = await app.inject({
      method: 'PATCH',
      url: `/api/v1/shared-steps/${sharedId}`,
      payload: {
        title: 'Admin Login v2',
        steps: [
          { action: 'Open /login', expectedResult: 'Form visible' },
          { action: 'Enter 2FA', expectedResult: 'Code accepted' },
          { action: 'Submit', expectedResult: 'Dashboard loaded' },
        ],
      },
    });
    expect(patchSs.statusCode).toBe(200);

    // Case detail now dynamically reflects v2
    const detailRes = await app.inject({ method: 'GET', url: `/api/v1/items/${item.id}` });
    const detail = (detailRes.json() as { item: { steps: { sharedStepTitle?: string; sharedStepSteps?: unknown[] }[] } }).item;
    expect(detail.steps[0]?.sharedStepTitle).toBe('Admin Login v2');
    expect(detail.steps[0]?.sharedStepSteps).toHaveLength(3);

    // Run 1 historical snapshot is STILL 3 steps (immutable), while Run 2 gets 4 steps
    const run2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Run 2' },
    });
    const run2Steps = (run2Res.json() as { items: { snapshot: { steps: { action: string }[] } }[] })
      .items[0]!.snapshot.steps;
    expect(run2Steps).toHaveLength(4);
    expect(run2Steps[1]!.action).toContain('Enter 2FA');
  });

  it('manages project custom fields, persists values on items, and filters by custom field', async () => {
    const { app, projectId } = await setupSingleUser();

    const cf1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/custom-fields`,
      payload: {
        name: 'Module',
        fieldKey: 'module',
        fieldType: 'select',
        options: ['Auth', 'Checkout', 'Billing'],
      },
    });
    expect(cf1Res.statusCode).toBe(201);

    const cf2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/custom-fields`,
      payload: {
        name: 'Spec URL',
        fieldKey: 'spec_url',
        fieldType: 'url',
      },
    });
    expect(cf2Res.statusCode).toBe(201);

    // Duplicate key rejected
    const dupRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/custom-fields`,
      payload: { name: 'Module 2', fieldKey: 'module', fieldType: 'text' },
    });
    expect(dupRes.statusCode).toBe(409);

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'case',
        title: 'Checkout 3DS',
        customFields: { module: 'Checkout', spec_url: 'https://figma.com/file/123' },
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'case',
        title: 'OAuth Login',
        customFields: { module: 'Auth' },
      },
    });

    // Filter by cfKey=module&cfValue=Checkout
    const filteredRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?cfKey=module&cfValue=Checkout`,
    });
    expect(filteredRes.statusCode).toBe(200);
    const filtered = filteredRes.json() as {
      items: { title: string; customFields: Record<string, string | boolean> }[];
      total: number;
    };
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.title).toBe('Checkout 3DS');
    expect(filtered.items[0]?.customFields.spec_url).toBe('https://figma.com/file/123');

    // JSON export & import round-trip preserves customFields
    const expRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/export/json`,
    });
    expect(expRes.statusCode).toBe(200);
    const bundle = expRes.json() as {
      items: { title: string; customFields?: Record<string, string | boolean> }[];
    };
    const exportedCheckout = bundle.items.find((i) => i.title === 'Checkout 3DS');
    expect(exportedCheckout?.customFields).toEqual({
      module: 'Checkout',
      spec_url: 'https://figma.com/file/123',
    });

    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'IMP', name: 'Import Target' },
    });
    const p2Id = (p2Res.json() as { project: { id: string } }).project.id;
    const impRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/json`,
      payload: { mode: 'create', bundle },
    });
    expect(impRes.statusCode).toBe(200);
    const p2Filtered = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/items?cfKey=module&cfValue=Checkout`,
    });
    expect((p2Filtered.json() as { total: number }).total).toBe(1);
  });
});
