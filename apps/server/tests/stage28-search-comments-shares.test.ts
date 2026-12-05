import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import type { FastifyInstance } from 'fastify';

describe('Stage 28: Global Search, Case Comments & Public Report Shares', () => {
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

  async function setupMultiUser() {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    apps.push(app);

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@test.local',
        password: 'Password123!',
        displayName: 'Admin User',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie = setupRes.cookies[0]!;
    const adminHeaders = { cookie: `${adminCookie.name}=${adminCookie.value}` };

    const createUser = async (email: string, displayName: string, role: string) => {
      const uRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: adminHeaders,
        payload: { email, password: 'Password123!', displayName, role },
      });
      expect(uRes.statusCode).toBe(201);
      const userId = (uRes.json() as { user: { id: string } }).user.id;
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      expect(loginRes.statusCode).toBe(200);
      const c = loginRes.cookies[0]!;
      return { userId, headers: { cookie: `${c.name}=${c.value}` } };
    };

    return { app, adminHeaders, createUser };
  }

  it('searches across projects, items, runs, and plans while enforcing viewer project isolation', async () => {
    const { app, adminHeaders, createUser } = await setupMultiUser();
    const viewer = await createUser('viewer@test.local', 'Viewer One', 'viewer');

    const p1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: adminHeaders,
      payload: { key: 'ALPHA', name: 'Alpha Checkout' },
    });
    const p1 = (p1Res.json() as { project: { id: string } }).project.id;

    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: adminHeaders,
      payload: { key: 'SECRET', name: 'Secret Billing' },
    });
    const p2 = (p2Res.json() as { project: { id: string } }).project.id;

    // Assign viewer ONLY to p1
    const assignRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${p1}/members`,
      headers: adminHeaders,
      payload: { userIds: [viewer.userId] },
    });
    expect(assignRes.statusCode).toBe(200);

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1}/items`,
      headers: adminHeaders,
      payload: { kind: 'case', title: 'Checkout payment card flow' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2}/items`,
      headers: adminHeaders,
      payload: { kind: 'case', title: 'Secret payment vault flow' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1}/plans`,
      headers: adminHeaders,
      payload: { title: 'Payment Release Plan' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1}/runs`,
      headers: adminHeaders,
      payload: { title: 'Payment Smoke Run' },
    });

    // Admin sees both projects' items
    const adminSearch = await app.inject({
      method: 'GET',
      url: '/api/v1/search?q=payment',
      headers: adminHeaders,
    });
    expect(adminSearch.statusCode).toBe(200);
    const adminData = adminSearch.json() as {
      items: { code: string }[];
      runs: { title: string }[];
      plans: { title: string }[];
    };
    expect(adminData.items.map((i) => i.code)).toEqual(
      expect.arrayContaining(['ALPHA-1', 'SECRET-1']),
    );
    expect(adminData.runs.length).toBe(1);
    expect(adminData.plans.length).toBe(1);

    // Viewer ONLY sees ALPHA-1, never SECRET-1
    const viewerSearch = await app.inject({
      method: 'GET',
      url: '/api/v1/search?q=payment',
      headers: viewer.headers,
    });
    expect(viewerSearch.statusCode).toBe(200);
    const viewerData = viewerSearch.json() as { items: { code: string }[] };
    expect(viewerData.items.map((i) => i.code)).toEqual(['ALPHA-1']);
  });

  it('supports test item comments CRUD with author & lead/admin delete permissions', async () => {
    const { app, adminHeaders, createUser } = await setupMultiUser();
    const tester1 = await createUser('t1@test.local', 'Tester One', 'tester');
    const tester2 = await createUser('t2@test.local', 'Tester Two', 'tester');

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: adminHeaders,
      payload: { key: 'CMT', name: 'Comments Project' },
    });
    const projectId = (pRes.json() as { project: { id: string } }).project.id;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: adminHeaders,
      payload: { kind: 'case', title: 'Login form validation' },
    });
    const itemId = (itemRes.json() as { item: { id: string } }).item.id;

    const c1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${itemId}/comments`,
      headers: tester1.headers,
      payload: { body: 'Please clarify step 2 expected result' },
    });
    expect(c1Res.statusCode).toBe(201);
    const c1Id = (c1Res.json() as { comment: { id: string } }).comment.id;

    // Tester 2 cannot delete Tester 1's comment
    const forbiddenDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${c1Id}`,
      headers: tester2.headers,
    });
    expect(forbiddenDel.statusCode).toBe(403);

    // Admin can delete Tester 1's comment
    const adminDel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/comments/${c1Id}`,
      headers: adminHeaders,
    });
    expect(adminDel.statusCode).toBe(200);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${itemId}/comments`,
      headers: tester1.headers,
    });
    expect(listRes.statusCode).toBe(200);
    expect((listRes.json() as { comments: unknown[] }).comments).toHaveLength(0);
  });

  it('creates public unauthenticated share report links and revokes them', async () => {
    const { app, adminHeaders } = await setupMultiUser();

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: adminHeaders,
      payload: { key: 'SHR', name: 'Share Project' },
    });
    const projectId = (pRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: adminHeaders,
      payload: { kind: 'case', title: 'Shareable test case' },
    });

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: adminHeaders,
      payload: { title: 'Stakeholder Release Run' },
    });
    const runId = (runRes.json() as { run: { id: string } }).run.id;

    const shareRes = await app.inject({
      method: 'POST',
      url: `/api/v1/runs/${runId}/shares`,
      headers: adminHeaders,
      payload: { label: 'For PM', expiresInDays: 7 },
    });
    expect(shareRes.statusCode).toBe(201);
    const share = (shareRes.json() as { share: { id: string; token: string; sharePath: string } })
      .share;

    // Public GET /r/:token works WITHOUT any auth cookie
    const pubRes = await app.inject({
      method: 'GET',
      url: share.sharePath,
    });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.headers['content-type']).toContain('text/html');
    expect(pubRes.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(pubRes.body).toContain('Stakeholder Release Run');

    // Revoke share link
    const revRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/runs/${runId}/shares/${share.id}`,
      headers: adminHeaders,
    });
    expect(revRes.statusCode).toBe(200);

    // Revoked token now returns 404
    const afterRevRes = await app.inject({
      method: 'GET',
      url: share.sharePath,
    });
    expect(afterRevRes.statusCode).toBe(404);
  });
});
