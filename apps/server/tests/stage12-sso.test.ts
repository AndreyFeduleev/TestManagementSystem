import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { escapeLdapFilterValue, type LdapAuthenticator } from '../src/services/ssoService.js';

function signRs256Jwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = 'test-key-1',
): string {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }), 'utf8').toString(
    'base64url',
  );
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .sign('RSA-SHA256', Buffer.from(`${header}.${body}`, 'utf8'), privateKey)
    .toString('base64url');
  return `${header}.${body}.${sig}`;
}

describe('Stage 12: Enterprise SSO (OIDC PKCE + LDAP)', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('reports disabled providers by default and enabled when configured', async () => {
    const cfgDisabled = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const db1 = createDatabase(cfgDisabled);
    handles.push(db1);
    await runMigrations(db1.db);
    const app1 = await buildApp({ config: cfgDisabled, dbHandle: db1 });

    const res1 = await app1.inject({ method: 'GET', url: '/api/v1/auth/providers' });
    expect(res1.statusCode).toBe(200);
    expect(res1.json()).toEqual({
      oidc: { enabled: false, label: 'SSO (OIDC)' },
      ldap: { enabled: false, label: 'LDAP / Active Directory' },
    });
    await app1.close();

    const cfgEnabled = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      OIDC_ISSUER_URL: 'https://idp.example.com',
      OIDC_CLIENT_ID: 'testfed-client',
      OIDC_REDIRECT_URI: 'http://127.0.0.1:3000/api/v1/auth/oidc/callback',
      OIDC_BUTTON_LABEL: 'Corp Keycloak',
      LDAP_URL: 'ldaps://ldap.example.com:636',
      LDAP_BASE_DN: 'dc=example,dc=com',
      LDAP_BUTTON_LABEL: 'Corp AD',
    });
    const db2 = createDatabase(cfgEnabled);
    handles.push(db2);
    await runMigrations(db2.db);
    const app2 = await buildApp({ config: cfgEnabled, dbHandle: db2 });

    const res2 = await app2.inject({ method: 'GET', url: '/api/v1/auth/providers' });
    expect(res2.statusCode).toBe(200);
    expect(res2.json()).toEqual({
      oidc: { enabled: true, label: 'Corp Keycloak' },
      ldap: { enabled: true, label: 'Corp AD' },
    });
    await app2.close();
  });

  it('completes OIDC PKCE login, verifies RS256 id_token, JIT-provisions user, and rejects tampered state', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
    jwk.kid = 'test-key-1';
    jwk.use = 'sig';
    jwk.alg = 'RS256';

    const issuer = 'https://idp.example.com';
    const clientId = 'testfed-client';
    let capturedNonce = '';

    const ssoFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url === `${issuer}/.well-known/openid-configuration`) {
        return new Response(
          JSON.stringify({
            issuer,
            authorization_endpoint: `${issuer}/auth`,
            token_endpoint: `${issuer}/token`,
            jwks_uri: `${issuer}/jwks`,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === `${issuer}/jwks`) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `${issuer}/token`) {
        const idToken = signRs256Jwt(
          {
            iss: issuer,
            sub: 'oidc-user-42',
            aud: clientId,
            exp: Math.floor(Date.now() / 1000) + 300,
            nonce: capturedNonce,
            email: 'Alice.Oidc@example.com',
            name: 'Alice OIDC',
          },
          privateKey,
        );
        return new Response(JSON.stringify({ id_token: idToken, access_token: 'tok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      SSO_DEFAULT_ROLE: 'tester',
      OIDC_ISSUER_URL: issuer,
      OIDC_CLIENT_ID: clientId,
      OIDC_REDIRECT_URI: 'http://127.0.0.1:3000/api/v1/auth/oidc/callback',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, ssoFetch });

    // 1. Start OIDC login
    const loginRes = await app.inject({ method: 'GET', url: '/api/v1/auth/oidc/login' });
    expect(loginRes.statusCode).toBe(302);
    const redirectUrl = new URL(loginRes.headers.location!);
    const state = redirectUrl.searchParams.get('state')!;
    capturedNonce = redirectUrl.searchParams.get('nonce')!;
    expect(redirectUrl.searchParams.get('code_challenge_method')).toBe('S256');
    const txCookie = loginRes.cookies.find((c) => c.name === 'testfed_oidc_tx');
    expect(txCookie).toBeDefined();

    // 2. Tampered state redirects to sso_error=failed
    const badStateRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oidc/callback?code=abc&state=tampered`,
      cookies: { testfed_oidc_tx: txCookie!.value },
    });
    expect(badStateRes.statusCode).toBe(302);
    expect(badStateRes.headers.location).toBe('/?sso_error=failed');

    // 3. Valid callback creates JIT user + session cookie
    const cbRes = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oidc/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
      cookies: { testfed_oidc_tx: txCookie!.value },
    });
    expect(cbRes.statusCode).toBe(302);
    expect(cbRes.headers.location).toBe('/');
    const sessionCookie = cbRes.cookies.find((c) => c.name === 'testfed_session');
    expect(sessionCookie).toBeDefined();

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      cookies: { testfed_session: sessionCookie!.value },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user).toMatchObject({
      email: 'alice.oidc@example.com',
      displayName: 'Alice OIDC',
      role: 'tester',
    });

    // 4. Disabled user is rejected on subsequent OIDC login
    await dbHandle.db
      .updateTable('users')
      .set({ is_active: 0 })
      .where('email', '=', 'alice.oidc@example.com')
      .execute();

    const login2 = await app.inject({ method: 'GET', url: '/api/v1/auth/oidc/login' });
    const r2 = new URL(login2.headers.location!);
    capturedNonce = r2.searchParams.get('nonce')!;
    const tx2 = login2.cookies.find((c) => c.name === 'testfed_oidc_tx')!;
    const cb2 = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/oidc/callback?code=auth-code-2&state=${encodeURIComponent(r2.searchParams.get('state')!)}`,
      cookies: { testfed_oidc_tx: tx2.value },
    });
    expect(cb2.statusCode).toBe(302);
    expect(cb2.headers.location).toBe('/?sso_error=disabled');

    await app.close();
  });

  it('escapes LDAP filters (RFC 4515), authenticates via LDAP, and blocks disabled accounts', async () => {
    expect(escapeLdapFilterValue('a*(b)\\c\0')).toBe('a\\2a\\28b\\29\\5cc\\00');

    const ldapAuthenticator: LdapAuthenticator = async (_cfg, username, password) => {
      if (username === 'bob' && password === 'secret123') {
        return {
          dn: 'uid=bob,ou=users,dc=example,dc=com',
          email: 'bob@example.com',
          displayName: 'Bob LDAP',
        };
      }
      return null;
    };

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      SSO_DEFAULT_ROLE: 'lead',
      LDAP_URL: 'ldap://ldap.example.com:389',
      LDAP_BASE_DN: 'dc=example,dc=com',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, ldapAuthenticator });

    // Invalid credentials -> 401
    const badRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/ldap/login',
      payload: { username: 'bob', password: 'wrong' },
    });
    expect(badRes.statusCode).toBe(401);

    // Valid credentials -> 200 + session cookie + JIT user
    const okRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/ldap/login',
      payload: { username: 'bob', password: 'secret123' },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().user).toMatchObject({
      email: 'bob@example.com',
      displayName: 'Bob LDAP',
      role: 'lead',
    });
    const sessionCookie = okRes.cookies.find((c) => c.name === 'testfed_session');
    expect(sessionCookie).toBeDefined();

    // Disabled user -> 403
    await dbHandle.db
      .updateTable('users')
      .set({ is_active: 0 })
      .where('email', '=', 'bob@example.com')
      .execute();

    const disabledRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/ldap/login',
      payload: { username: 'bob', password: 'secret123' },
    });
    expect(disabledRes.statusCode).toBe(403);

    await app.close();
  });
});
