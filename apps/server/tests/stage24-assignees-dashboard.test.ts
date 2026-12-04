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

describe('Stage 24: Run Item Assignees & Project Dashboard', () => {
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
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage24-'));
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
        email: 'admin@stage24.local',
        password: 'Password123!',
        displayName: 'Admin User',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    const testerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'tester@stage24.local',
        password: 'Password123!',
        displayName: 'QA Tester',
        role: 'tester',
      },
    });
    const testerId = (testerRes.json() as { user: { id: string } }).user.id;

    // Viewer should NOT appear in assignable users
    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'viewer@stage24.local',
        password: 'Password123!',
        displayName: 'Stakeholder Viewer',
        role: 'viewer',
      },
    });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'TEAM', name: 'Team Project', description: 'QA Dashboard' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: {
        kind: 'case',
        title: 'Auto Login',
        priority: 'critical',
        automationStatus: 'automated',
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: {
        kind: 'checklist',
        title: 'Smoke UI',
        priority: 'medium',
        automationStatus: 'manual',
        checklistItems: [{ title: 'Header loads' }],
      },
    });

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Sprint 12 Regression', includeAllActive: true },
    });
    const runDetail = runRes.json() as {
      run: { id: string };
      items: Array<{ id: string; snapshot: { code: string } }>;
    };

    return {
      app,
      adminCookie,
      testerId,
      projectId,
      runId: runDetail.run.id,
      runItems: runDetail.items,
    };
  }

  it('lists assignable users, assigns & bulk-assigns run items, and rejects closed runs', async () => {
    const { app, adminCookie, testerId, projectId, runId, runItems } = await setupApp();

    const assigneesRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/assignees`,
      headers: { cookie: adminCookie },
    });
    expect(assigneesRes.statusCode).toBe(200);
    const users = (assigneesRes.json() as { users: Array<{ id: string; role: string }> }).users;
    expect(users.map((u) => u.role).sort()).toEqual(['admin', 'tester']);

    // Assign single item
    const item1 = runItems[0]!;
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/run-items/${item1.id}`,
      headers: { cookie: adminCookie },
      payload: { assignedTo: testerId },
    });
    expect(patchRes.statusCode).toBe(200);
    const patched = patchRes.json() as {
      runItem: { assignedTo: string | null; assignedToName: string | null; resultSource: string | null };
    };
    expect(patched.runItem.assignedTo).toBe(testerId);
    expect(patched.runItem.assignedToName).toBe('QA Tester');
    expect(patched.runItem.resultSource).toBeNull();

    // Bulk assign all items to tester, then unassign
    const bulkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${runId}/assign`,
      headers: { cookie: adminCookie },
      payload: { runItemIds: runItems.map((i) => i.id), assignedTo: testerId },
    });
    expect(bulkRes.statusCode).toBe(200);
    expect((bulkRes.json() as { updatedCount: number }).updatedCount).toBe(2);

    const unassignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${runId}/assign`,
      headers: { cookie: adminCookie },
      payload: { runItemIds: [item1.id], assignedTo: null },
    });
    expect(unassignRes.statusCode).toBe(200);

    // Close run -> bulk assign rejected
    await app.inject({
      method: 'PATCH',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie: adminCookie },
      payload: { status: 'closed' },
    });
    const closedAssign = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${runId}/assign`,
      headers: { cookie: adminCookie },
      payload: { runItemIds: [item1.id], assignedTo: testerId },
    });
    expect(closedAssign.statusCode).toBe(400);
  });

  it('computes aggregated project dashboard metrics', async () => {
    const { app, adminCookie, projectId, runItems } = await setupApp();

    // Link an issue to run item 1
    await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItems[0]!.id}/issues`,
      headers: { cookie: adminCookie },
      payload: { provider: 'youtrack', externalKey: 'TEAM-99', externalUrl: 'https://yt.local/TEAM-99' },
    });

    const dashRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/dashboard`,
      headers: { cookie: adminCookie },
    });
    expect(dashRes.statusCode).toBe(200);
    const dash = dashRes.json() as {
      project: { key: string };
      repository: {
        totalItems: number;
        casesCount: number;
        checklistsCount: number;
        automatedCount: number;
        automationCoveragePct: number;
        byPriority: { critical: number; medium: number };
      };
      runs: { totalRuns: number; openRunsCount: number };
      issues: { totalLinkedIssues: number; recentIssues: Array<{ externalKey: string }> };
    };

    expect(dash.project.key).toBe('TEAM');
    expect(dash.repository.totalItems).toBe(2);
    expect(dash.repository.casesCount).toBe(1);
    expect(dash.repository.checklistsCount).toBe(1);
    expect(dash.repository.automatedCount).toBe(1);
    expect(dash.repository.automationCoveragePct).toBe(50);
    expect(dash.repository.byPriority.critical).toBe(1);
    expect(dash.repository.byPriority.medium).toBe(1);
    expect(dash.runs.totalRuns).toBe(1);
    expect(dash.runs.openRunsCount).toBe(1);
    expect(dash.issues.totalLinkedIssues).toBe(1);
    expect(dash.issues.recentIssues[0]?.externalKey).toBe('TEAM-99');
  });
});
