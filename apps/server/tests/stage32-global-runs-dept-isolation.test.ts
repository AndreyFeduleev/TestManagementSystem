import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 32: Global Cross-Project Runs & Department-Level Isolation', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('supports GET/POST /api/v1/runs across projects and isolates tester via project_members', async () => {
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
    expect(setupRes.statusCode).toBe(201);
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    // 2. Create tester user
    const userRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'qa-dept@corp.local',
        password: 'Password123!',
        displayName: 'Dept QA',
        role: 'tester',
      },
    });
    expect(userRes.statusCode).toBe(201);
    const testerId = (userRes.json() as { user: { id: string } }).user.id;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'qa-dept@corp.local', password: 'Password123!' },
    });
    expect(loginRes.statusCode).toBe(200);
    const testerCookie = extractCookie(loginRes.headers['set-cookie']);

    // 3. Create 2 projects with 1 test case each
    const p1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'MOB', name: 'Mobile App' },
    });
    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'WEB', name: 'Web Portal' },
    });
    const p1Id = (p1Res.json() as { project: { id: string } }).project.id;
    const p2Id = (p2Res.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Mobile login', steps: [{ action: 'Login', expectedResult: 'OK' }] },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/items`,
      headers: { cookie: adminCookie },
      payload: { kind: 'case', title: 'Web checkout', steps: [{ action: 'Pay', expectedResult: 'OK' }] },
    });

    // 4. Create a cross-project run across MOB + WEB
    const crossRunRes = await app.inject({
      method: 'POST',
      url: '/api/v1/runs',
      headers: { cookie: adminCookie },
      payload: {
        title: 'Release 2.0 Smoke (MOB + WEB)',
        environment: 'staging',
        projectIds: [p1Id, p2Id],
      },
    });
    expect(crossRunRes.statusCode).toBe(201);
    const crossBody = crossRunRes.json() as {
      run: { id: string; stats: { total: number } };
      items: { snapshot: { code: string } }[];
    };
    expect(crossBody.run.stats.total).toBe(2);
    expect(crossBody.items.map((i) => i.snapshot.code).sort()).toEqual(['MOB-1', 'WEB-1']);

    // 5. Create a dedicated WEB-only run
    const webRunRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/runs`,
      headers: { cookie: adminCookie },
      payload: { title: 'Web Regression', includeAllActive: true },
    });
    expect(webRunRes.statusCode).toBe(201);

    // 6. Unassigned tester sees both projects & both runs
    const listAllBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/runs',
      headers: { cookie: testerCookie },
    });
    expect(listAllBefore.statusCode).toBe(200);
    expect((listAllBefore.json() as { runs: unknown[] }).runs.length).toBe(2);

    // Filter by query
    const filtered = await app.inject({
      method: 'GET',
      url: '/api/v1/runs?q=Regression&status=open',
      headers: { cookie: testerCookie },
    });
    expect((filtered.json() as { runs: { title: string }[] }).runs.map((r) => r.title)).toEqual([
      'Web Regression',
    ]);

    // 7. Assign tester to MOB only -> department isolation kicks in!
    const membersRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${p1Id}/members`,
      headers: { cookie: adminCookie },
      payload: { userIds: [testerId] },
    });
    expect(membersRes.statusCode).toBe(200);

    // Tester now sees ONLY MOB in GET /projects and ONLY MOB runs in GET /runs
    const projAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: testerCookie },
    });
    expect((projAfter.json() as { projects: { key: string }[] }).projects.map((p) => p.key)).toEqual([
      'MOB',
    ]);

    const runsAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/runs',
      headers: { cookie: testerCookie },
    });
    expect(
      (runsAfter.json() as { runs: { title: string }[] }).runs.map((r) => r.title),
    ).toEqual(['Release 2.0 Smoke (MOB + WEB)']);

    // Tester gets 403 when trying to access WEB directly
    const webDenied = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/runs`,
      headers: { cookie: testerCookie },
    });
    expect(webDenied.statusCode).toBe(403);
  });
});
