import { afterEach, describe, expect, it } from 'vitest';
import { computeChecklistStatus } from '@testfed/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 5: Test Runs, Immutable Snapshots, Checklist Aggregation & Issue Links', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('computes checklist status from sub-item results accurately', () => {
    expect(computeChecklistStatus(0, [])).toBe('untested');
    expect(computeChecklistStatus(3, [{ status: 'passed' }])).toBe('untested');
    expect(
      computeChecklistStatus(3, [
        { status: 'passed' },
        { status: 'passed' },
        { status: 'passed' },
      ]),
    ).toBe('passed');
    expect(
      computeChecklistStatus(3, [
        { status: 'passed' },
        { status: 'failed' },
        { status: 'passed' },
      ]),
    ).toBe('failed');
    expect(
      computeChecklistStatus(3, [
        { status: 'passed' },
        { status: 'blocked' },
        { status: 'passed' },
      ]),
    ).toBe('blocked');
    expect(
      computeChecklistStatus(2, [{ status: 'skipped' }, { status: 'skipped' }]),
    ).toBe('skipped');
  });

  it('preserves immutable snapshots after editing/purging source items, aggregates checklist results, links issues, and locks closed runs', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'RUN', name: 'Runner Project' },
    });
    const projectId = proj.json().project.id as string;

    const caseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'case',
        title: 'Original Checkout Flow',
        steps: [
          { action: 'Add item to cart', expectedResult: 'Counter shows 1' },
          { action: 'Pay with card', expectedResult: 'Order confirmed' },
        ],
      },
    });
    const caseId = caseRes.json().item.id as string;

    const checklistRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'checklist',
        title: 'Mobile Smoke',
        checklistItems: [
          { title: 'App launches' },
          { title: 'Push notifications arrive' },
          { title: 'Logout works' },
        ],
      },
    });
    const checklistId = checklistRes.json().item.id as string;
    const cItems = checklistRes.json().item.checklistItems as { id: string }[];

    // Create Test Run
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: {
        title: 'Release 1.0 Smoke',
        environment: 'iOS 18 / Stage',
        itemIds: [caseId, checklistId],
      },
    });
    expect(runRes.statusCode).toBe(201);
    const runId = runRes.json().run.id as string;
    expect(runRes.json().run.stats).toEqual({
      total: 2,
      untested: 2,
      passed: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
    });

    const runItems = runRes.json().items as {
      id: string;
      snapshot: { kind: string; title: string; steps: unknown[] };
    }[];
    const caseRunItem = runItems.find((i) => i.snapshot.kind === 'case')!;
    const checklistRunItem = runItems.find((i) => i.snapshot.kind === 'checklist')!;

    // Edit and then purge original test case -> snapshot inside run must remain intact
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/items/${caseId}`,
      payload: { title: 'Edited Title', steps: [{ action: 'Changed', expectedResult: 'Changed' }] },
    });
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/items/${caseId}/purge`,
    });

    const afterPurgeRun = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${runId}`,
    });
    const reloadedCaseRunItem = (
      afterPurgeRun.json().items as {
        id: string;
        testItemId: string | null;
        snapshot: { title: string; steps: unknown[] };
      }[]
    ).find((i) => i.id === caseRunItem.id)!;
    expect(reloadedCaseRunItem.testItemId).toBeNull();
    expect(reloadedCaseRunItem.snapshot.title).toBe('Original Checkout Flow');
    expect(reloadedCaseRunItem.snapshot.steps).toHaveLength(2);

    // Execute checklist with 2 passed + 1 failed -> auto-aggregates to failed
    const failChecklistRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${checklistRunItem.id}`,
      payload: {
        itemResults: [
          { itemId: cItems[0]!.id, status: 'passed' },
          { itemId: cItems[1]!.id, status: 'failed', note: 'APNs timeout' },
          { itemId: cItems[2]!.id, status: 'passed' },
        ],
      },
    });
    expect(failChecklistRes.statusCode).toBe(200);
    expect(failChecklistRes.json().runItem.status).toBe('failed');
    expect(failChecklistRes.json().stats.failed).toBe(1);

    // Fix 2nd item -> auto-aggregates to passed
    const passChecklistRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${checklistRunItem.id}`,
      payload: {
        itemResults: [
          { itemId: cItems[0]!.id, status: 'passed' },
          { itemId: cItems[1]!.id, status: 'passed' },
          { itemId: cItems[2]!.id, status: 'passed' },
        ],
      },
    });
    expect(passChecklistRes.statusCode).toBe(200);
    expect(passChecklistRes.json().runItem.status).toBe('passed');
    expect(passChecklistRes.json().stats.passed).toBe(1);

    // Link YouTrack issue to case run item
    const linkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${caseRunItem.id}/issues`,
      payload: {
        provider: 'youtrack',
        externalKey: 'YT-42',
        externalUrl: 'https://yt.local/issue/YT-42',
        cachedTitle: 'Card payment fails',
      },
    });
    expect(linkRes.statusCode).toBe(201);
    const linkId = linkRes.json().issueLink.id as string;

    const runWithIssue = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${runId}`,
    });
    const itemWithIssue = (
      runWithIssue.json().items as { id: string; issueLinks: { externalKey: string }[] }[]
    ).find((i) => i.id === caseRunItem.id)!;
    expect(itemWithIssue.issueLinks).toHaveLength(1);
    expect(itemWithIssue.issueLinks[0]?.externalKey).toBe('YT-42');

    // Unlink issue
    const unlinkRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/issues/${linkId}`,
    });
    expect(unlinkRes.statusCode).toBe(200);

    // Close run -> further updates to run items are rejected with 400
    const closeRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      payload: { status: 'closed' },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().run.status).toBe('closed');
    expect(closeRes.json().run.closedAt).toBeTruthy();

    const lockedUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${caseRunItem.id}`,
      payload: { status: 'passed' },
    });
    expect(lockedUpdate.statusCode).toBe(400);

    await app.close();
  });
});
