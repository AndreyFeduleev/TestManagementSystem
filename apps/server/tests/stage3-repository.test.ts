import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error('Missing set-cookie header');
  const firstPart = raw.split(';')[0];
  if (!firstPart) throw new Error('Malformed set-cookie header');
  return firstPart;
}

async function setupMultiUserApp(handles: DbHandle[]) {
  const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
  const dbHandle = createDatabase(config);
  handles.push(dbHandle);
  await runMigrations(dbHandle.db);
  const app = await buildApp({ config, dbHandle });

  const setupRes = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/setup',
    payload: {
      email: 'admin@testfed.local',
      password: 'AdminPassword123',
      displayName: 'Admin',
    },
  });
  const adminCookie = extractSessionCookie(setupRes.headers['set-cookie']);

  async function createAndLogin(email: string, role: 'lead' | 'tester' | 'viewer') {
    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email,
        password: 'UserPassword123',
        displayName: role.toUpperCase(),
        role,
      },
    });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email, password: 'UserPassword123' },
    });
    return extractSessionCookie(loginRes.headers['set-cookie']);
  }

  const leadCookie = await createAndLogin('lead@testfed.local', 'lead');
  const testerCookie = await createAndLogin('tester@testfed.local', 'tester');
  const viewerCookie = await createAndLogin('viewer@testfed.local', 'viewer');

  return { app, adminCookie, leadCookie, testerCookie, viewerCookie };
}

describe('Stage 3: Projects, Suites, Test Cases, Checklists, Copy, Tags & Trash', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('enforces project RBAC, uppercases key, and rejects duplicate keys', async () => {
    const { app, leadCookie, testerCookie, viewerCookie } = await setupMultiUserApp(handles);

    // Tester cannot create project
    const testerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: testerCookie },
      payload: { key: 'web', name: 'Web App' },
    });
    expect(testerCreate.statusCode).toBe(403);

    // Lead can create project, key is uppercased
    const leadCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: leadCookie },
      payload: { key: 'web', name: 'Web App', description: 'Main portal' },
    });
    expect(leadCreate.statusCode).toBe(201);
    expect(leadCreate.json().project.key).toBe('WEB');

    // Duplicate key returns 409
    const dupCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: leadCookie },
      payload: { key: 'WEB', name: 'Duplicate' },
    });
    expect(dupCreate.statusCode).toBe(409);

    // Viewer sees 0 projects before assignment, and 1 project after lead assigns access
    const projectId = leadCreate.json().project.id as string;
    const viewerListBefore = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: viewerCookie },
    });
    expect(viewerListBefore.statusCode).toBe(200);
    expect(viewerListBefore.json().projects).toHaveLength(0);

    const viewerMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: viewerCookie },
    });
    const viewerId = viewerMe.json().user.id as string;
    await app.inject({
      method: 'PUT',
      url: `/api/v1/projects/${projectId}/members`,
      headers: { cookie: leadCookie },
      payload: { userIds: [viewerId] },
    });

    const viewerList = await app.inject({
      method: 'GET',
      url: '/api/v1/projects',
      headers: { cookie: viewerCookie },
    });
    expect(viewerList.statusCode).toBe(200);
    expect(viewerList.json().projects).toHaveLength(1);

    const viewerWrite = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: viewerCookie },
      payload: { kind: 'case', title: 'Blocked' },
    });
    expect(viewerWrite.statusCode).toBe(403);

    await app.close();
  });

  it('creates, edits, filters, and deep-copies test cases and checklists', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app: FastifyInstance = await buildApp({ config, dbHandle });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'app', name: 'Mobile App' },
    });
    const projectId = projRes.json().project.id as string;

    // Create a test case
    const caseRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'case',
        title: 'User login with valid credentials',
        preconditions: 'Account exists',
        priority: 'critical',
        tags: ['Smoke', 'Auth'],
        steps: [
          { action: 'Open login screen', expectedResult: 'Form is visible' },
          { action: 'Submit email and password', expectedResult: 'Dashboard opens' },
        ],
      },
    });
    expect(caseRes.statusCode).toBe(201);
    const createdCase = caseRes.json().item;
    expect(createdCase.code).toBe('APP-1');
    expect(createdCase.steps).toHaveLength(2);
    expect(createdCase.tags).toEqual(['auth', 'smoke']);

    // Create a checklist
    const checklistRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: {
        kind: 'checklist',
        title: 'Release Smoke Checklist',
        priority: 'high',
        tags: ['smoke', 'ios'],
        checklistItems: [
          { section: 'Auth', title: 'Login works', expectedHint: '200 OK' },
          { section: 'Profile', title: 'Avatar loads' },
        ],
      },
    });
    expect(checklistRes.statusCode).toBe(201);
    const createdChecklist = checklistRes.json().item;
    expect(createdChecklist.code).toBe('APP-2');
    expect(createdChecklist.checklistItems).toHaveLength(2);

    // Edit case steps and tags
    const patchCase = await app.inject({
      method: 'PATCH',
      url: `/api/v1/items/${createdCase.id}`,
      payload: {
        title: 'User login with email & password',
        tags: ['auth'],
        steps: [{ action: 'Login via form', expectedResult: 'Redirected to /projects' }],
      },
    });
    expect(patchCase.statusCode).toBe(200);
    expect(patchCase.json().item.steps).toHaveLength(1);
    expect(patchCase.json().item.tags).toEqual(['auth']);

    // Filter by kind, tag, q
    const filterByTag = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?tag=ios`,
    });
    expect(filterByTag.json().total).toBe(1);
    expect(filterByTag.json().items[0].code).toBe('APP-2');

    const searchQ = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?q=APP-1`,
    });
    expect(searchQ.json().total).toBe(1);
    expect(searchQ.json().items[0].title).toBe('User login with email & password');

    // Deep copy case
    const copyCase = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${createdCase.id}/copy`,
      payload: {},
    });
    expect(copyCase.statusCode).toBe(201);
    expect(copyCase.json().item.code).toBe('APP-3');
    expect(copyCase.json().item.title).toBe('User login with email & password (Copy)');
    expect(copyCase.json().item.steps).toHaveLength(1);
    expect(copyCase.json().item.tags).toEqual(['auth']);

    // Deep copy checklist
    const copyChecklist = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${createdChecklist.id}/copy`,
      payload: { title: 'Android Smoke Checklist' },
    });
    expect(copyChecklist.statusCode).toBe(201);
    expect(copyChecklist.json().item.code).toBe('APP-4');
    expect(copyChecklist.json().item.title).toBe('Android Smoke Checklist');
    expect(copyChecklist.json().item.checklistItems).toHaveLength(2);

    await app.close();
  });

  it('manages nested suite tree, prevents cycles, copies suite subtree, and handles suite delete safely', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'TREE', name: 'Tree Project' },
    });
    const projectId = projRes.json().project.id as string;

    const parentSuite = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      payload: { title: 'Auth' },
    });
    const parentId = parentSuite.json().suite.id as string;

    const childSuite = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      payload: { parentId, title: '2FA' },
    });
    const childId = childSuite.json().suite.id as string;

    // Cycle check: cannot move parent under its own child
    const cycleRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/suites/${parentId}`,
      payload: { parentId: childId },
    });
    expect(cycleRes.statusCode).toBe(400);

    // Add 1 active item in parent, 1 active item in child, and 1 trashed item in child
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { suiteId: parentId, kind: 'case', title: 'Sign in' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { suiteId: childId, kind: 'checklist', title: 'OTP checklist' },
    });
    const trashedItemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { suiteId: childId, kind: 'case', title: 'Old trashed' },
    });
    await app.inject({
      method: 'DELETE',
      url: `/api/v1/items/${trashedItemRes.json().item.id}`,
    });

    // Copy entire Auth suite subtree
    const copyTreeRes = await app.inject({
      method: 'POST',
      url: `/api/v1/suites/${parentId}/copy`,
      payload: {},
    });
    expect(copyTreeRes.statusCode).toBe(201);
    expect(copyTreeRes.json().suite.title).toBe('Auth (Copy)');
    expect(copyTreeRes.json().copiedSuiteCount).toBe(2);
    expect(copyTreeRes.json().copiedItemCount).toBe(2); // trashed item excluded

    // Delete original parent suite -> child moves to root safely, items remain intact
    const delSuiteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/suites/${parentId}`,
    });
    expect(delSuiteRes.statusCode).toBe(200);

    const rootItems = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?suiteId=root`,
    });
    expect(rootItems.json().total).toBe(1);
    expect(rootItems.json().items[0].title).toBe('Sign in');

    await app.close();
  });

  it('supports trash soft-delete, restore, and lead/admin-only purge', async () => {
    const { app, leadCookie, testerCookie } = await setupMultiUserApp(handles);

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: leadCookie },
      payload: { key: 'TRASH', name: 'Trash Project' },
    });
    const projectId = projRes.json().project.id as string;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: testerCookie },
      payload: { kind: 'case', title: 'Temp case' },
    });
    const itemId = itemRes.json().item.id as string;

    // Tester moves item to trash
    const trashRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/items/${itemId}`,
      headers: { cookie: testerCookie },
    });
    expect(trashRes.statusCode).toBe(200);

    const activeList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: testerCookie },
    });
    expect(activeList.json().total).toBe(0);

    const trashList = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?deleted=true`,
      headers: { cookie: testerCookie },
    });
    expect(trashList.json().total).toBe(1);

    // Tester cannot purge
    const testerPurge = await app.inject({
      method: 'DELETE',
      url: `/api/v1/items/${itemId}/purge`,
      headers: { cookie: testerCookie },
    });
    expect(testerPurge.statusCode).toBe(403);

    // Tester restores item
    const restoreRes = await app.inject({
      method: 'POST',
      url: `/api/v1/items/${itemId}/restore`,
      headers: { cookie: testerCookie },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().item.deletedAt).toBeNull();

    // Lead permanently purges item
    const leadPurge = await app.inject({
      method: 'DELETE',
      url: `/api/v1/items/${itemId}/purge`,
      headers: { cookie: leadCookie },
    });
    expect(leadPurge.statusCode).toBe(200);

    const afterPurge = await app.inject({
      method: 'GET',
      url: `/api/v1/items/${itemId}`,
      headers: { cookie: leadCookie },
    });
    expect(afterPurge.statusCode).toBe(404);

    await app.close();
  });
});
