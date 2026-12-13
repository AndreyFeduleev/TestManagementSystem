import { afterEach, describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS } from '@testfed/shared';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 36: Granular RBAC (role permissions matrix, role reassignment, user permission overrides)', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('supports editing role permissions, reassigning user roles, and per-user allow/deny overrides', async () => {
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

    // Create tester user
    const createTesterRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'tester@corp.local',
        password: 'Password123!',
        displayName: 'Tester',
        role: 'tester',
      },
    });
    expect(createTesterRes.statusCode).toBe(201);
    const testerId = (createTesterRes.json() as { user: { id: string } }).user.id;

    const testerLoginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@corp.local', password: 'Password123!' },
    });
    const testerCookie = extractCookie(testerLoginRes.headers['set-cookie']);

    // Create a project
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'RBAC', name: 'RBAC Project' },
    });
    const projectId = (projRes.json() as { project: { id: string } }).project.id;

    // 2. Non-admin cannot access RBAC endpoints
    const nonAdminRbac = await app.inject({
      method: 'GET',
      url: '/api/v1/rbac/roles',
      headers: { cookie: testerCookie },
    });
    expect(nonAdminRbac.statusCode).toBe(403);

    // 3. Admin fetches role permissions matrix
    const rolesRes = await app.inject({
      method: 'GET',
      url: '/api/v1/rbac/roles',
      headers: { cookie: adminCookie },
    });
    expect(rolesRes.statusCode).toBe(200);
    const rolesBody = rolesRes.json() as {
      roles: Record<string, string[]>;
      allPermissions: string[];
    };
    expect(rolesBody.allPermissions).toEqual([...ALL_PERMISSIONS]);
    expect(rolesBody.roles.tester).not.toContain('projects.manage');

    // 4. Tester initially cannot create a project
    const blockedCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: testerCookie },
      payload: { key: 'T1', name: 'Blocked' },
    });
    expect(blockedCreate.statusCode).toBe(403);

    // 5. Admin grants 'projects.manage' to 'tester' role globally
    const updateRoleRes = await app.inject({
      method: 'PUT',
      url: '/api/v1/rbac/roles/tester/permissions',
      headers: { cookie: adminCookie },
      payload: {
        permissions: ['items.read', 'runs.read', 'export.csv', 'items.write', 'runs.write', 'projects.manage'],
      },
    });
    expect(updateRoleRes.statusCode).toBe(200);

    // Now tester CAN create a project and /auth/me reflects updated permissions
    const meAfterRole = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: testerCookie },
    });
    expect((meAfterRole.json() as { user: { permissions: string[] } }).user.permissions).toContain(
      'projects.manage',
    );

    const allowedCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: testerCookie },
      payload: { key: 'T2', name: 'Allowed Project' },
    });
    expect(allowedCreate.statusCode).toBe(201);

    // 6. Per-user permission overrides: deny 'items.write', allow 'projects.edit' for this specific tester
    const overrideRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/users/${testerId}/permissions`,
      headers: { cookie: adminCookie },
      payload: {
        allow: ['projects.edit'],
        deny: ['items.write'],
      },
    });
    expect(overrideRes.statusCode).toBe(200);

    // Tester can now edit project metadata (via allow override)
    const editProjRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/projects/${projectId}`,
      headers: { cookie: testerCookie },
      payload: { name: 'Edited by Override' },
    });
    expect(editProjRes.statusCode).toBe(200);

    // Tester can NO LONGER create items (via deny override)
    const deniedItemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: testerCookie },
      payload: { kind: 'case', title: 'Denied Item' },
    });
    expect(deniedItemRes.statusCode).toBe(403);

    // 7. Reassign tester's role to 'lead' via PATCH /api/v1/users/:id
    const reassignRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${testerId}`,
      headers: { cookie: adminCookie },
      payload: { role: 'lead' },
    });
    expect(reassignRes.statusCode).toBe(200);
    expect((reassignRes.json() as { user: { role: string } }).user.role).toBe('lead');

    // Admin role cannot be modified via RBAC endpoints
    const adminEditBlock = await app.inject({
      method: 'PUT',
      url: '/api/v1/rbac/roles/admin/permissions',
      headers: { cookie: adminCookie },
      payload: { permissions: ['items.read'] },
    });
    expect(adminEditBlock.statusCode).toBe(400);
  });
});
