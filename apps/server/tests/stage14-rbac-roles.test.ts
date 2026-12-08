import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 14: Granular RBAC Roles, Project Cloning & Viewer Project Isolation', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('enforces admin / lead / tester / viewer permissions, project cloning, and viewer project isolation', async () => {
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

    // 2. Create lead, tester, viewer
    const createUser = async (email: string, role: 'lead' | 'tester' | 'viewer') => {
      const uRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: { cookie: adminCookie },
        payload: { email, password: 'Password123!', displayName: role.toUpperCase(), role },
      });
      expect(uRes.statusCode).toBe(201);
      const id = uRes.json().user.id as string;

      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      expect(loginRes.statusCode).toBe(200);
      return { id, cookie: extractCookie(loginRes.headers['set-cookie']) };
    };

    const lead = await createUser('lead@corp.local', 'lead');
    const tester = await createUser('tester@corp.local', 'tester');
    const viewer = await createUser('viewer@corp.local', 'viewer');

    // 3. Lead creates Project A + Suite + Case + Run
    const projARes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: lead.cookie },
      payload: { key: 'PROJA', name: 'Project A' },
    });
    expect(projARes.statusCode).toBe(201);
    const projAId = projARes.json().project.id;

    const suiteRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/suites`,
      headers: { cookie: lead.cookie },
      payload: { title: 'Core' },
    });
    const suiteId = suiteRes.json().suite.id;

    const caseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/items`,
      headers: { cookie: lead.cookie },
      payload: {
        suiteId,
        kind: 'case',
        title: 'Checkout case',
        tags: ['smoke'],
        steps: [{ action: 'Pay', expectedResult: 'OK' }],
      },
    });
    const caseId = caseRes.json().item.id;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/runs`,
      headers: { cookie: lead.cookie },
      payload: { title: 'Run A', includeAllActive: true },
    });
    const runId = runRes.json().run.id;
    const runItemId = runRes.json().items[0].id;

    // 4. Lead clones Project A -> Project B
    const cloneRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projAId}/copy`,
      headers: { cookie: lead.cookie },
      payload: { key: 'PROJB', name: 'Project B' },
    });
    expect(cloneRes.statusCode).toBe(201);
    const projBId = cloneRes.json().project.id;
    expect(cloneRes.json().project.caseCount).toBe(1);

    const projBItems = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projBId}/items`,
      headers: { cookie: lead.cookie },
    });
    expect(projBItems.json().items[0].code).toBe('PROJB-1');

    // 5. Tester: sees projects, edits content, CANNOT edit project settings or create/clone/delete projects
    const testerList = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: tester.cookie },
    });
    expect(testerList.json().projects).toHaveLength(2);

    const testerEditProj = await app.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projAId}`,
      headers: { cookie: tester.cookie },
      payload: { name: 'Project A (Edited by Tester)' },
    });
    expect(testerEditProj.statusCode).toBe(403);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/v1/projects',
          headers: { cookie: tester.cookie },
          payload: { key: 'NOPE', name: 'Blocked' },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/v1/projects/${projAId}/copy`,
          headers: { cookie: tester.cookie },
          payload: { key: 'NOPE2', name: 'Blocked Clone' },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/projects/${projAId}`,
          headers: { cookie: tester.cookie },
        })
      ).statusCode,
    ).toBe(403);

    // 6. Lead assigns Viewer ONLY to Project A
    const assignRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projAId}/members`,
      headers: { cookie: lead.cookie },
      payload: { userIds: [viewer.id] },
    });
    expect(assignRes.statusCode).toBe(200);

    // Viewer lists ONLY Project A
    const viewerProjects = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: viewer.cookie },
    });
    expect(viewerProjects.statusCode).toBe(200);
    expect(viewerProjects.json().projects.map((p: { id: string }) => p.id)).toEqual([projAId]);

    // Viewer can read Project A items, runs, and HTML report
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projAId}/items`,
          headers: { cookie: viewer.cookie },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/runs/${runId}`,
          headers: { cookie: viewer.cookie },
        })
      ).statusCode,
    ).toBe(200);

    // Viewer is BLOCKED (403) from unassigned Project B
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projBId}/items`,
          headers: { cookie: viewer.cookie },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/v1/projects/${projBId}/export/csv`,
          headers: { cookie: viewer.cookie },
        })
      ).statusCode,
    ).toBe(403);

    // Viewer is BLOCKED (403) from ALL writes (including updating run item in TMS)
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/run-items/${runItemId}`,
          headers: { cookie: viewer.cookie },
          payload: { status: 'passed' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/items/${caseId}`,
          headers: { cookie: viewer.cookie },
          payload: { title: 'Hacked' },
        })
      ).statusCode,
    ).toBe(403);

    // 7. Lead CAN delete Project B
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/v1/projects/${projBId}`,
          headers: { cookie: lead.cookie },
        })
      ).statusCode,
    ).toBe(200);

    await app.close();
  });
});
