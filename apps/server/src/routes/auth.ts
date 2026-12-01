import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  LdapLoginInputSchema,
  LoginInputSchema,
  SetupAdminInputSchema,
  type AuthMeResponse,
  type AuthProvidersResponse,
} from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { recordAuditEvent } from '../auth/audit.js';
import { LoginLockoutGuard } from '../auth/loginGuard.js';
import { hashPassword, generateSessionToken, hashSessionToken, verifyPassword } from '../auth/password.js';
import { SESSION_COOKIE_NAME, toPublicUser } from '../auth/plugin.js';
import { ServiceHttpError } from '../services/repositoryService.js';
import {
  createPkcePair,
  defaultLdapAuthenticate,
  discoverOidc,
  exchangeOidcCode,
  getSsoSigningSecret,
  isLdapEnabled,
  isOidcEnabled,
  provisionOrFindSsoUser,
  signOidcTx,
  verifyOidcTx,
  type LdapAuthenticator,
} from '../services/ssoService.js';

const OIDC_TX_COOKIE_NAME = 'testfed_oidc_tx';

async function createSessionForUser(
  dbHandle: DbHandle,
  config: AppConfig,
  userId: string,
  reply: FastifyReply,
): Promise<void> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.SESSION_TTL_HOURS * 3600 * 1000);

  await dbHandle.db
    .insertInto('sessions')
    .values({
      id: crypto.randomUUID(),
      user_id: userId,
      token_hash: tokenHash,
      expires_at: expiresAt.toISOString(),
      created_at: now.toISOString(),
    })
    .execute();

  reply.setCookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.COOKIE_SECURE,
    path: '/',
    maxAge: config.SESSION_TTL_HOURS * 3600,
  });
}

export interface AuthRouteDeps {
  ssoFetch?: typeof fetch;
  ldapAuthenticator?: LdapAuthenticator;
  loginGuard?: LoginLockoutGuard;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
  deps: AuthRouteDeps = {},
): Promise<void> {
  const ssoFetch = deps.ssoFetch ?? fetch;
  const ldapAuthenticator = deps.ldapAuthenticator ?? defaultLdapAuthenticate;
  const loginGuard =
    deps.loginGuard ??
    new LoginLockoutGuard({
      maxAttempts: config.LOGIN_MAX_ATTEMPTS,
      lockoutMinutes: config.LOGIN_LOCKOUT_MINUTES,
    });

  app.get('/api/v1/auth/providers', async (_request, reply): Promise<AuthProvidersResponse> => {
    const enabled = config.AUTH_MODE === 'multi-user';
    return reply.send({
      oidc: {
        enabled: enabled && isOidcEnabled(config),
        label: config.OIDC_BUTTON_LABEL,
      },
      ldap: {
        enabled: enabled && isLdapEnabled(config),
        label: config.LDAP_BUTTON_LABEL,
      },
    });
  });

  app.get('/api/v1/auth/me', async (request, reply): Promise<AuthMeResponse> => {
    let needsSetup = false;
    if (config.AUTH_MODE === 'multi-user') {
      const countRow = await dbHandle.db
        .selectFrom('users')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .executeTakeFirst();
      needsSetup = Number(countRow?.count ?? 0) === 0;
    }

    return reply.send({
      authMode: config.AUTH_MODE,
      needsSetup,
      user: request.currentUser,
    });
  });

  app.post(
    '/api/v1/auth/setup',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Setup is only available in multi-user mode' });
      }

      const input = SetupAdminInputSchema.parse(request.body);
      const countRow = await dbHandle.db
        .selectFrom('users')
        .select(({ fn }) => fn.countAll<number>().as('count'))
        .executeTakeFirst();

      if (Number(countRow?.count ?? 0) > 0) {
        return reply.code(409).send({ error: 'Initial admin is already configured' });
      }

      const now = new Date().toISOString();
      const userId = crypto.randomUUID();
      const userRow = {
        id: userId,
        email: input.email.toLowerCase(),
        password_hash: await hashPassword(input.password),
        display_name: input.displayName,
        role: 'admin' as const,
        auth_provider: 'local',
        external_subject: null,
        is_active: 1,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('users').values(userRow).execute();
      await createSessionForUser(dbHandle, config, userId, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userId,
        action: 'auth.setup_admin',
        entityType: 'user',
        entityId: userId,
        metadata: { email: userRow.email },
      });

      return reply.code(201).send({ user: toPublicUser(userRow) });
    },
  );

  app.post(
    '/api/v1/auth/login',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Login is only available in multi-user mode' });
      }

      const input = LoginInputSchema.parse(request.body);
      const email = input.email.toLowerCase();
      const clientIp = request.ip;
      const userAgent =
        typeof request.headers['user-agent'] === 'string'
          ? request.headers['user-agent']
          : null;

      const lockCheck = loginGuard.check(email, clientIp);
      if (lockCheck.locked) {
        reply.header('Retry-After', String(lockCheck.retryAfterSeconds));
        return reply.code(429).send({
          error: 'Too many failed login attempts. Try again later.',
          retryAfterSeconds: lockCheck.retryAfterSeconds,
        });
      }

      const userRow = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('email', '=', email)
        .executeTakeFirst();

      if (
        !userRow ||
        userRow.is_active !== 1 ||
        !userRow.password_hash ||
        !(await verifyPassword(input.password, userRow.password_hash))
      ) {
        const failure = loginGuard.recordFailure(email, clientIp);
        await recordAuditEvent(dbHandle.db, {
          actorUserId: userRow?.id ?? null,
          action: 'auth.login_failed',
          entityType: 'user',
          entityId: userRow?.id ?? null,
          metadata: {
            email,
            ip: clientIp,
            userAgent,
            attempts: failure.failures,
            locked: failure.locked,
          },
        });
        if (failure.locked) {
          reply.header('Retry-After', String(failure.retryAfterSeconds));
          return reply.code(429).send({
            error: 'Too many failed login attempts. Try again later.',
            retryAfterSeconds: failure.retryAfterSeconds,
          });
        }
        return reply.code(401).send({ error: 'Invalid email or password' });
      }

      loginGuard.reset(email, clientIp);
      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.login',
        entityType: 'user',
        entityId: userRow.id,
        metadata: { ip: clientIp, userAgent },
      });

      return reply.code(200).send({ user: toPublicUser(userRow) });
    },
  );

  app.post('/api/v1/auth/logout', async (request, reply) => {
    if (request.sessionId) {
      await dbHandle.db.deleteFrom('sessions').where('id', '=', request.sessionId).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'auth.logout',
        entityType: 'session',
        entityId: request.sessionId,
      });
    }

    reply.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return reply.code(200).send({ ok: true });
  });

  app.get('/api/v1/auth/oidc/login', async (_request, reply) => {
    if (config.AUTH_MODE !== 'multi-user' || !isOidcEnabled(config)) {
      return reply.code(404).send({ error: 'OIDC SSO is not enabled' });
    }

    const discovery = await discoverOidc(config.OIDC_ISSUER_URL, ssoFetch);
    const state = crypto.randomBytes(24).toString('base64url');
    const nonce = crypto.randomBytes(24).toString('base64url');
    const { codeVerifier, codeChallenge } = createPkcePair();

    const secret = getSsoSigningSecret(config);
    const txToken = signOidcTx(
      {
        state,
        nonce,
        codeVerifier,
        exp: Date.now() + 10 * 60 * 1000,
      },
      secret,
    );

    reply.setCookie(OIDC_TX_COOKIE_NAME, txToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.COOKIE_SECURE,
      path: '/',
      maxAge: 600,
    });

    const authUrl = new URL(discovery.authorization_endpoint);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('client_id', config.OIDC_CLIENT_ID);
    authUrl.searchParams.set('redirect_uri', config.OIDC_REDIRECT_URI);
    authUrl.searchParams.set('scope', config.OIDC_SCOPES);
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', nonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');

    return reply.redirect(authUrl.toString());
  });

  app.get<{
    Querystring: { code?: string; state?: string; error?: string };
  }>('/api/v1/auth/oidc/callback', async (request, reply) => {
    if (config.AUTH_MODE !== 'multi-user' || !isOidcEnabled(config)) {
      return reply.code(404).send({ error: 'OIDC SSO is not enabled' });
    }

    const txCookie = request.cookies[OIDC_TX_COOKIE_NAME];
    reply.clearCookie(OIDC_TX_COOKIE_NAME, { path: '/' });

    if (request.query.error || !request.query.code || !request.query.state || !txCookie) {
      return reply.redirect('/?sso_error=failed');
    }

    const secret = getSsoSigningSecret(config);
    const tx = verifyOidcTx(txCookie, secret);
    if (!tx || tx.state !== request.query.state) {
      return reply.redirect('/?sso_error=failed');
    }

    try {
      const discovery = await discoverOidc(config.OIDC_ISSUER_URL, ssoFetch);
      const profile = await exchangeOidcCode(
        config,
        discovery,
        request.query.code,
        tx.codeVerifier,
        tx.nonce,
        ssoFetch,
      );
      const userRow = await provisionOrFindSsoUser(dbHandle.db, config, {
        provider: 'oidc',
        subject: profile.subject,
        email: profile.email,
        displayName: profile.displayName,
      });

      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.login_oidc',
        entityType: 'user',
        entityId: userRow.id,
        metadata: { email: userRow.email },
      });

      return reply.redirect('/');
    } catch (err) {
      if (err instanceof ServiceHttpError && err.statusCode === 403) {
        return reply.redirect('/?sso_error=disabled');
      }
      return reply.redirect('/?sso_error=failed');
    }
  });

  app.post(
    '/api/v1/auth/ldap/login',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user' || !isLdapEnabled(config)) {
        return reply.code(404).send({ error: 'LDAP authentication is not enabled' });
      }

      const input = LdapLoginInputSchema.parse(request.body);
      const username = input.username.toLowerCase();
      const clientIp = request.ip;
      const userAgent =
        typeof request.headers['user-agent'] === 'string'
          ? request.headers['user-agent']
          : null;

      const lockCheck = loginGuard.check(`ldap:${username}`, clientIp);
      if (lockCheck.locked) {
        reply.header('Retry-After', String(lockCheck.retryAfterSeconds));
        return reply.code(429).send({
          error: 'Too many failed login attempts. Try again later.',
          retryAfterSeconds: lockCheck.retryAfterSeconds,
        });
      }

      const ldapProfile = await ldapAuthenticator(config, input.username, input.password);
      if (!ldapProfile) {
        const failure = loginGuard.recordFailure(`ldap:${username}`, clientIp);
        await recordAuditEvent(dbHandle.db, {
          actorUserId: null,
          action: 'auth.login_ldap_failed',
          entityType: 'user',
          entityId: null,
          metadata: {
            username,
            ip: clientIp,
            userAgent,
            attempts: failure.failures,
            locked: failure.locked,
          },
        });
        if (failure.locked) {
          reply.header('Retry-After', String(failure.retryAfterSeconds));
          return reply.code(429).send({
            error: 'Too many failed login attempts. Try again later.',
            retryAfterSeconds: failure.retryAfterSeconds,
          });
        }
        return reply.code(401).send({ error: 'Invalid LDAP credentials' });
      }

      loginGuard.reset(`ldap:${username}`, clientIp);
      const userRow = await provisionOrFindSsoUser(dbHandle.db, config, {
        provider: 'ldap',
        subject: ldapProfile.dn,
        email: ldapProfile.email,
        displayName: ldapProfile.displayName,
      });

      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.login_ldap',
        entityType: 'user',
        entityId: userRow.id,
        metadata: { email: userRow.email, ip: clientIp, userAgent },
      });

      return reply.code(200).send({ user: toPublicUser(userRow) });
    },
  );
}
