import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import {
  ActivateAccountInputSchema,
  AuthTokenPurposeSchema,
  ChangePasswordInputSchema,
  ForgotPasswordInputSchema,
  LdapLoginInputSchema,
  LoginInputSchema,
  ResetPasswordInputSchema,
  SetupAdminInputSchema,
  type AuthMeResponse,
  type AuthProvidersResponse,
} from '@testfed/shared';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { recordAuditEvent } from '../auth/audit.js';
import { LoginLockoutGuard } from '../auth/loginGuard.js';
import { hashPassword, generateSessionToken, hashSessionToken, verifyPassword } from '../auth/password.js';
import { requireAuth, SESSION_COOKIE_NAME, toPublicUser } from '../auth/plugin.js';
import {
  consumeAuthTokenAndSetPassword,
  createAuthToken,
  inspectAuthToken,
  resolvePublicBaseUrl,
} from '../services/authTokenService.js';
import {
  buildPasswordResetEmail,
  createMailSender,
  type MailSender,
} from '../services/mailService.js';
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
  mailSender?: MailSender;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
  deps: AuthRouteDeps = {},
): Promise<void> {
  const ssoFetch = deps.ssoFetch ?? fetch;
  const ldapAuthenticator = deps.ldapAuthenticator ?? defaultLdapAuthenticate;
  const mailSender = deps.mailSender ?? createMailSender(config);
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

  app.get<{ Querystring: { token?: string; purpose?: string } }>(
    '/api/v1/auth/token-info',
    {
      config: {
        rateLimit: { max: 20, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      const parsedPurpose = AuthTokenPurposeSchema.safeParse(request.query.purpose);
      if (!parsedPurpose.success || !request.query.token) {
        return reply.send({ valid: false });
      }
      const info = await inspectAuthToken(dbHandle.db, request.query.token, parsedPurpose.data);
      return reply.send(info);
    },
  );

  app.post(
    '/api/v1/auth/activate',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Activation is only available in multi-user mode' });
      }

      const input = ActivateAccountInputSchema.parse(request.body);
      const userRow = await consumeAuthTokenAndSetPassword(dbHandle.db, {
        rawToken: input.token,
        purpose: 'invite',
        newPassword: input.password,
      });

      loginGuard.reset(userRow.email, request.ip);
      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.account_activated',
        entityType: 'user',
        entityId: userRow.id,
        metadata: { email: userRow.email, ip: request.ip },
      });

      return reply.code(200).send({ user: toPublicUser(userRow) });
    },
  );

  app.post(
    '/api/v1/auth/forgot-password',
    {
      config: {
        rateLimit: { max: 5, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Password reset is only available in multi-user mode' });
      }

      const input = ForgotPasswordInputSchema.parse(request.body);
      const email = input.email.toLowerCase();

      if (mailSender.isConfigured) {
        const userRow = await dbHandle.db
          .selectFrom('users')
          .selectAll()
          .where('email', '=', email)
          .where('is_active', '=', 1)
          .executeTakeFirst();

        if (userRow) {
          const { rawToken } = await createAuthToken(dbHandle.db, {
            userId: userRow.id,
            purpose: 'password_reset',
            ttlMs: config.RESET_TTL_MINUTES * 60 * 1000,
            createdBy: null,
          });
          const baseUrl = resolvePublicBaseUrl(config, request);
          const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
          const mail = buildPasswordResetEmail({
            displayName: userRow.display_name,
            resetUrl,
            ttlMinutes: config.RESET_TTL_MINUTES,
          });
          await mailSender.sendMail({ to: userRow.email, ...mail });
          await recordAuditEvent(dbHandle.db, {
            actorUserId: userRow.id,
            action: 'auth.password_reset_requested',
            entityType: 'user',
            entityId: userRow.id,
            metadata: { ip: request.ip },
          });
        }
      }

      return reply.code(200).send({
        ok: true,
        smtpConfigured: mailSender.isConfigured,
      });
    },
  );

  app.post(
    '/api/v1/auth/reset-password',
    {
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Password reset is only available in multi-user mode' });
      }

      const input = ResetPasswordInputSchema.parse(request.body);
      const userRow = await consumeAuthTokenAndSetPassword(dbHandle.db, {
        rawToken: input.token,
        purpose: 'password_reset',
        newPassword: input.password,
      });

      loginGuard.reset(userRow.email, request.ip);
      await createSessionForUser(dbHandle, config, userRow.id, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userRow.id,
        action: 'auth.password_reset_completed',
        entityType: 'user',
        entityId: userRow.id,
        metadata: { email: userRow.email, ip: request.ip },
      });

      return reply.code(200).send({ user: toPublicUser(userRow) });
    },
  );

  app.post(
    '/api/v1/auth/change-password',
    {
      preHandler: requireAuth,
      config: {
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
    },
    async (request, reply) => {
      if (config.AUTH_MODE !== 'multi-user') {
        return reply.code(400).send({ error: 'Password change is only available in multi-user mode' });
      }

      const input = ChangePasswordInputSchema.parse(request.body);
      const userId = request.currentUser!.id;
      const userRow = await dbHandle.db
        .selectFrom('users')
        .selectAll()
        .where('id', '=', userId)
        .executeTakeFirst();

      if (!userRow || !userRow.password_hash) {
        return reply.code(400).send({ error: 'Local password is not configured for this account' });
      }

      const validCurrent = await verifyPassword(input.currentPassword, userRow.password_hash);
      if (!validCurrent) {
        return reply.code(400).send({ error: 'Current password is incorrect' });
      }

      const nowIso = new Date().toISOString();
      const newHash = await hashPassword(input.newPassword);

      await dbHandle.db.transaction().execute(async (trx) => {
        await trx
          .updateTable('users')
          .set({ password_hash: newHash, updated_at: nowIso })
          .where('id', '=', userId)
          .execute();
        await trx.deleteFrom('sessions').where('user_id', '=', userId).execute();
      });

      await createSessionForUser(dbHandle, config, userId, reply);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: userId,
        action: 'auth.password_changed',
        entityType: 'user',
        entityId: userId,
        metadata: { ip: request.ip },
      });

      return reply.code(200).send({ ok: true });
    },
  );
}
