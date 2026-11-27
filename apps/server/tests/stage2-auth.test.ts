import { afterEach, describe, expect, it } from 'vitest';
import {
  AuthMeResponseSchema,
  hasPermission,
  type Permission,
  type UserRole,
} from '@testfed/shared';
import { buildApp } from '../src/app.js';
import { hashPassword, verifyPassword } from '../src/auth/password.js';
import { SESSION_COOKIE_NAME } from '../src/auth/plugin.js';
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

describe('Stage 2: Auth, Sessions, RBAC, CSRF & Audit Events', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('hashes and verifies passwords with unique scrypt salts', async () => {
    const h1 = await hashPassword('StrongPass123!');
    const h2 = await hashPassword('StrongPass123!');

    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('StrongPass123!', h1)).toBe(true);
    expect(await verifyPassword('WrongPass', h1)).toBe(false);
  });

  it('enforces RBAC permission matrix across admin, lead, tester, viewer', () => {
    const matrix: Record<UserRole, Permission[]> = {
      admin: [
        'users.manage',
        'projects.manage',
        'integrations.manage',
        'items.write',
        'items.purge',
        'runs.write',
        'items.read',
        'runs.read',
        'export.csv',
      ],
      lead: [
        'projects.manage',
        'integrations.manage',
        'items.write',
        'items.purge',
        'runs.write',
        'items.read',
        'runs.read',
        'export.csv',
      ],
      tester: ['items.write', 'runs.write', 'items.read', 'runs.read', 'export.csv'],
      viewer: ['items.read', 'runs.read', 'export.csv'],
    };

    for (const [role, allowed] of Object.entries(matrix) as [UserRole, Permission[]][]) {
      expect(hasPermission(role, 'items.read')).toBe(true);
      expect(hasPermission(role, 'users.manage')).toBe(allowed.includes('users.manage'));
      expect(hasPermission(role, 'projects.manage')).toBe(allowed.includes('projects.manage'));
      expect(hasPermission(role, 'items.purge')).toBe(allowed.includes('items.purge'));
      expect(hasPermission(role, 'items.write')).toBe(allowed.includes('items.write'));
      expect(hasPermission(role, 'runs.write')).toBe(allowed.includes('runs.write'));
    }
  });

  it('auto-authenticates Local Admin in single-user mode', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const app = await buildApp({ config, dbHandle });

    const meRes = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(meRes.statusCode).toBe(200);
    const me = AuthMeResponseSchema.parse(meRes.json());
    expect(me.authMode).toBe('single-user');
    expect(me.needsSetup).toBe(false);
    expect(me.user?.role).toBe('admin');

    const usersRes = await app.inject({ method: 'GET', url: '/api/v1/users' });
    expect(usersRes.statusCode).toBe(200);
    expect(usersRes.json().users).toHaveLength(1);

    await app.close();
  });

  it('supports full multi-user lifecycle: setup, logout, login, RBAC, deactivation, CSRF & audit', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const app = await buildApp({ config, dbHandle });

    // 1. Initial state requires setup and blocks /users
    const initialMe = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(initialMe.statusCode).toBe(200);
    expect(initialMe.json()).toEqual({
      authMode: 'multi-user',
      needsSetup: true,
      user: null,
    });

    const unauthUsers = await app.inject({ method: 'GET', url: '/api/v1/users' });
    expect(unauthUsers.statusCode).toBe(401);

    // 2. Setup initial admin
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@company.local',
        password: 'AdminPassword123',
        displayName: 'Main Admin',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const setCookieHeader = setupRes.headers['set-cookie'];
    const rawSetCookie = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
    expect(rawSetCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(rawSetCookie).toContain('HttpOnly');
    expect(rawSetCookie).toContain('SameSite=Lax');

    const adminCookie = extractSessionCookie(setCookieHeader);

    // Second setup must fail with 409
    const secondSetup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'other@company.local',
        password: 'AdminPassword123',
        displayName: 'Other',
      },
    });
    expect(secondSetup.statusCode).toBe(409);

    // 3. Logout revokes session
    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: adminCookie },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
    });
    expect(afterLogout.statusCode).toBe(401);

    // 4. Login rejects wrong password and accepts valid password
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@company.local', password: 'wrong' },
    });
    expect(badLogin.statusCode).toBe(401);

    const goodLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@company.local', password: 'AdminPassword123' },
    });
    expect(goodLogin.statusCode).toBe(200);
    const freshAdminCookie = extractSessionCookie(goodLogin.headers['set-cookie']);

    // 5. CSRF origin mismatch returns 403
    const csrfBlocked = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: {
        cookie: freshAdminCookie,
        host: '127.0.0.1:3000',
        origin: 'https://evil.example',
      },
      payload: {
        email: 'csrf@company.local',
        password: 'Password123',
        displayName: 'CSRF',
        role: 'tester',
      },
    });
    expect(csrfBlocked.statusCode).toBe(403);

    // 6. Admin creates tester and viewer
    const createTester = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: freshAdminCookie },
      payload: {
        email: 'tester@company.local',
        password: 'TesterPassword123',
        displayName: 'QA Tester',
        role: 'tester',
      },
    });
    expect(createTester.statusCode).toBe(201);
    const testerId = createTester.json().user.id as string;

    const createViewer = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: freshAdminCookie },
      payload: {
        email: 'viewer@company.local',
        password: 'ViewerPassword123',
        displayName: 'QA Viewer',
        role: 'viewer',
      },
    });
    expect(createViewer.statusCode).toBe(201);

    // Tester login + 403 on users/audit
    const testerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@company.local', password: 'TesterPassword123' },
    });
    expect(testerLogin.statusCode).toBe(200);
    const testerCookie = extractSessionCookie(testerLogin.headers['set-cookie']);

    const testerUsers = await app.inject({
      method: 'GET',
      url: '/api/v1/users',
      headers: { cookie: testerCookie },
    });
    expect(testerUsers.statusCode).toBe(403);

    const testerAudit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit',
      headers: { cookie: testerCookie },
    });
    expect(testerAudit.statusCode).toBe(403);

    // 7. Deactivate tester -> existing session stops working immediately
    const deactivateTester = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${testerId}`,
      headers: { cookie: freshAdminCookie },
      payload: { isActive: false },
    });
    expect(deactivateTester.statusCode).toBe(200);
    expect(deactivateTester.json().user.isActive).toBe(false);

    const testerMeAfter = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: testerCookie },
    });
    expect(testerMeAfter.json().user).toBeNull();

    const testerLoginAfter = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@company.local', password: 'TesterPassword123' },
    });
    expect(testerLoginAfter.statusCode).toBe(401);

    // 8. Admin cannot deactivate the last active admin
    const adminId = goodLogin.json().user.id as string;
    const selfDeactivate = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${adminId}`,
      headers: { cookie: freshAdminCookie },
      payload: { isActive: false },
    });
    expect(selfDeactivate.statusCode).toBe(400);

    // 9. Audit log captures events
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/v1/audit',
      headers: { cookie: freshAdminCookie },
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = (auditRes.json().events as { action: string }[]).map((e) => e.action);
    expect(actions).toContain('auth.setup_admin');
    expect(actions).toContain('auth.login');
    expect(actions).toContain('user.created');
    expect(actions).toContain('user.updated');

    await app.close();
  });
});
