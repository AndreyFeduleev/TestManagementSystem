import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { LoginLockoutGuard } from '../src/auth/loginGuard.js';
import { assertSafeProductionConfig, loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 15: Production Security Hardening', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('assertSafeProductionConfig rejects public single-user in production unless overridden', () => {
    const publicSingle = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      HOST: '0.0.0.0',
    });
    expect(() => assertSafeProductionConfig(publicSingle, 'production')).toThrow(
      /AUTH_MODE=single-user/,
    );
    expect(() => assertSafeProductionConfig(publicSingle, 'development')).not.toThrow();

    const loopbackSingle = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      HOST: '127.0.0.1',
    });
    expect(() => assertSafeProductionConfig(loopbackSingle, 'production')).not.toThrow();

    const multiPublic = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      HOST: '0.0.0.0',
    });
    expect(() => assertSafeProductionConfig(multiPublic, 'production')).not.toThrow();

    const overridden = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      HOST: '0.0.0.0',
      ALLOW_INSECURE_SINGLE_USER: 'true',
    });
    expect(() => assertSafeProductionConfig(overridden, 'production')).not.toThrow();
  });

  it('LoginLockoutGuard locks after N failures, expires after window, and resets on success', () => {
    let now = 1_000_000;
    const guard = new LoginLockoutGuard({
      maxAttempts: 3,
      lockoutMinutes: 10,
      now: () => now,
    });

    expect(guard.check('qa@corp.local', '10.0.0.5').locked).toBe(false);

    expect(guard.recordFailure('qa@corp.local', '10.0.0.5')).toMatchObject({
      locked: false,
      failures: 1,
    });
    expect(guard.recordFailure('qa@corp.local', '10.0.0.5')).toMatchObject({
      locked: false,
      failures: 2,
    });
    const third = guard.recordFailure('qa@corp.local', '10.0.0.5');
    expect(third.locked).toBe(true);
    expect(third.failures).toBe(3);
    expect(third.retryAfterSeconds).toBe(600);

    // Different IP is unaffected
    expect(guard.check('qa@corp.local', '10.0.0.99').locked).toBe(false);

    // Halfway through lockout -> still locked
    now += 5 * 60 * 1000;
    const mid = guard.check('qa@corp.local', '10.0.0.5');
    expect(mid.locked).toBe(true);
    expect(mid.retryAfterSeconds).toBe(300);

    // After lockout window -> unlocked
    now += 5 * 60 * 1000 + 1;
    expect(guard.check('qa@corp.local', '10.0.0.5').locked).toBe(false);

    // Reset clears failures
    guard.recordFailure('qa@corp.local', '10.0.0.5');
    guard.reset('qa@corp.local', '10.0.0.5');
    expect(guard.recordFailure('qa@corp.local', '10.0.0.5').failures).toBe(1);
  });

  it('locks brute-force local login per forwarded IP and records audit events with IP', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      TRUST_PROXY: 'true',
      LOGIN_MAX_ATTEMPTS: '3',
      LOGIN_LOCKOUT_MINUTES: '15',
      RATE_LIMIT_MAX: '0',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@corp.local',
        password: 'StrongPassword123!',
        displayName: 'Corp Admin',
      },
    });
    expect(setupRes.statusCode).toBe(201);

    // 2 failed attempts from 203.0.113.10 -> 401
    for (let i = 0; i < 2; i += 1) {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: {
          'x-forwarded-for': '203.0.113.10',
          'user-agent': 'TestRunner/1.0',
        },
        payload: { email: 'admin@corp.local', password: 'WrongPassword!' },
      });
      expect(failRes.statusCode).toBe(401);
    }

    // 3rd failed attempt -> 429 + Retry-After
    const lockRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: {
        'x-forwarded-for': '203.0.113.10',
        'user-agent': 'TestRunner/1.0',
      },
      payload: { email: 'admin@corp.local', password: 'WrongPassword!' },
    });
    expect(lockRes.statusCode).toBe(429);
    expect(Number(lockRes.headers['retry-after'])).toBeGreaterThan(0);

    // Even valid password from locked IP is blocked
    const blockedValidRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': '203.0.113.10' },
      payload: { email: 'admin@corp.local', password: 'StrongPassword123!' },
    });
    expect(blockedValidRes.statusCode).toBe(429);

    // Valid login from a different IP succeeds
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { 'x-forwarded-for': '198.51.100.7' },
      payload: { email: 'admin@corp.local', password: 'StrongPassword123!' },
    });
    expect(okRes.statusCode).toBe(200);

    const audits = await dbHandle.db
      .selectFrom('audit_events')
      .select(['action', 'metadata_json'])
      .where('action', 'in', ['auth.login_failed', 'auth.login'])
      .orderBy('created_at', 'asc')
      .execute();

    const failedAudits = audits.filter((a) => a.action === 'auth.login_failed');
    expect(failedAudits.length).toBe(3);
    const lastFailedMeta = JSON.parse(failedAudits[2]!.metadata_json ?? '{}');
    expect(lastFailedMeta).toMatchObject({
      email: 'admin@corp.local',
      ip: '203.0.113.10',
      userAgent: 'TestRunner/1.0',
      attempts: 3,
      locked: true,
    });

    const successAudits = audits.filter((a) => a.action === 'auth.login');
    expect(successAudits.length).toBe(1);
    const successMeta = JSON.parse(successAudits[0]!.metadata_json ?? '{}');
    expect(successMeta.ip).toBe('198.51.100.7');
  });

  it('locks brute-force LDAP login and audits auth.login_ldap_failed', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      LDAP_URL: 'ldap://ldap.corp.local',
      LDAP_BASE_DN: 'dc=corp,dc=local',
      LOGIN_MAX_ATTEMPTS: '2',
      RATE_LIMIT_MAX: '0',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const app = await buildApp({
      config,
      dbHandle,
      ldapAuthenticator: async () => null,
    });

    const first = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/ldap/login',
      payload: { username: 'jdoe', password: 'bad' },
    });
    expect(first.statusCode).toBe(401);

    const second = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/ldap/login',
      payload: { username: 'jdoe', password: 'bad' },
    });
    expect(second.statusCode).toBe(429);
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0);

    const audits = await dbHandle.db
      .selectFrom('audit_events')
      .select(['action'])
      .where('action', '=', 'auth.login_ldap_failed')
      .execute();
    expect(audits.length).toBe(2);
  });

  it('enforces global API rate limit while keeping /api/v1/health exempt, and sets security headers', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      RATE_LIMIT_MAX: '4',
      COOKIE_SECURE: 'true',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // Exhaust global API rate limit (max 4)
    for (let i = 0; i < 4; i += 1) {
      const r = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
      expect(r.statusCode).toBe(200);
      expect(r.headers['strict-transport-security']).toContain('max-age=31536000');
      expect(r.headers['referrer-policy']).toBe('same-origin');
      expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    }

    const limited = await app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(limited.statusCode).toBe(429);

    // Health endpoint remains accessible for Docker/LB probes
    const health = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(health.statusCode).toBe(200);

    // Without COOKIE_SECURE, HSTS is not emitted (safe for http://127.0.0.1)
    const localConfig = loadConfig({
      DATABASE_URL: ':memory:',
      COOKIE_SECURE: 'false',
    });
    const localDb = createDatabase(localConfig);
    handles.push(localDb);
    await runMigrations(localDb.db);
    const localApp = await buildApp({ config: localConfig, dbHandle: localDb });
    const localHealth = await localApp.inject({ method: 'GET', url: '/api/v1/health' });
    expect(localHealth.headers['strict-transport-security']).toBeUndefined();
  });
});
