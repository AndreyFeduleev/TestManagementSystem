import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 33: RBAC v2 (projects.edit, runs.manage, per-project roles, lead viewer invites, strict membership)', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    delete process.env.STRICT_PROJECT_MEMBERSHIP;
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('enforces projects.edit, runs.manage, per-project roles, and lead inviting viewers', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // 1. Setup admin
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@corp.local',
        password: 'Password123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    const mkUser = async (email: string, role: 'lead' | 'tester') => {
      const uRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: { cookie: adminCookie },
        payload: { email, password: 'Password123!', displayName: email, role },
      });
      const id = (uRes.json() as { user: { id: string } }).user.id;
      const lRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      return { id, cookie: extractCookie(lRes.headers['set-cookie']) };
    };

    const lead = await mkUser('lead@corp.local', 'lead');
    const tester = await mkUser('tester@corp.local', 'tester');

    // 2. Create 2 projects with 1 test case each
    const pARes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'PRJA', name: 'Project A' },
    });
    const pBRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'PRJB', name: 'Project B' },
    });
    const projAId = (pARes.json() as { project: { id: string } }).project.id;
    const projBId = (pBRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Case A1' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projBId}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Case B1' },
    });

    const runARes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Run A', includeAllActive: true },
    });
    const runAId = (runARes.json() as { run: { id: string } }).run.id;
    const runAItemId = (runARes.json() as { items: { id: string }[] }).items[0]!.id;

    // 3. Global tester CANNOT edit project metadata, close runs, or create test plans
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/projects/${projAId}`,
          headers: { cookie: tester.cookie },
          payload: { name: 'Blocked Edit' },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/runs/${runAId}`,
          headers: { cookie: tester.cookie },
          payload: { status: 'closed' },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projAId}/plans`,
          headers: { cookie: tester.cookie },
          payload: { title: 'Release 1.0' },
        })
      ).statusCode,
    ).toBe(403);

    // Tester CAN execute run items
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/run-items/${runAItemId}`,
          headers: { cookie: tester.cookie },
          payload: { status: 'passed' },
        })
      ).statusCode,
    ).toBe(200);

    // 4. Per-project roles: tester is LEAD on Project A and VIEWER on Project B
    await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projAId}/members`,
      headers: { cookie: adminCookie },
      payload: { members: [{ userId: tester.id, role: 'lead' }] },
    });
    await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projBId}/members`,
      headers: { cookie: adminCookie },
      payload: { members: [{ userId: tester.id, role: 'viewer' }] },
    });

    // Now tester CAN edit Project A, create test plan on A, and close Run A!
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/projects/${projAId}`,
          headers: { cookie: tester.cookie },
          payload: { name: 'Project A (Lead Override)' },
        })
      ).statusCode,
    ).toBe(200);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projAId}/plans`,
          headers: { cookie: tester.cookie },
          payload: { title: 'Release 1.0' },
        })
      ).statusCode,
    ).toBe(201);

    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/runs/${runAId}`,
          headers: { cookie: tester.cookie },
          payload: { status: 'closed' },
        })
      ).statusCode,
    ).toBe(200);

    // And on Project B (role=viewer), tester CANNOT create items!
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projBId}/items`,
          headers: { cookie: tester.cookie },
          payload: { kind: 'case', title: 'Blocked in B' },
        })
      ).statusCode,
    ).toBe(403);

    // 5. Lead CAN invite viewer, CANNOT invite tester/admin
    const invViewer = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: lead.cookie },
      payload: { email: 'pm@corp.local', displayName: 'PM Viewer', role: 'viewer' },
    });
    expect(invViewer.statusCode).toBe(201);

    const invTester = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: lead.cookie },
      payload: { email: 'other@corp.local', displayName: 'Blocked', role: 'tester' },
    });
    expect(invTester.statusCode).toBe(403);
  });

  it('enforces STRICT_PROJECT_MEMBERSHIP=true for unassigned lead/tester users', async () => {
    process.env.STRICT_PROJECT_MEMBERSHIP = 'true';
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      STRICT_PROJECT_MEMBERSHIP: 'true',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: { email: 'admin@corp.local', password: 'Password123!', displayName: 'Admin' },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: { email: 'newqa@corp.local', password: 'Password123!', displayName: 'New QA', role: 'tester' },
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'newqa@corp.local', password: 'Password123!' },
    });
    const qaCookie = extractCookie(loginRes.headers['set-cookie']);

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'SEC', name: 'Secret Project' },
    });
    const projId = (pRes.json() as { project: { id: string } }).project.id;

    // Unassigned tester sees 0 projects and gets 403 on direct access
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: qaCookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { projects: unknown[] }).projects).toEqual([]);

    const directRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projId}/items`,
      headers: { cookie: qaCookie },
    });
    expect(directRes.statusCode).toBe(403);
  });
});
