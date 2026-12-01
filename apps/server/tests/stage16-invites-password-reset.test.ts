import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { hashSessionToken } from '../src/auth/password.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  buildInviteEmail,
  SmtpMailSender,
  type MailMessage,
  type MailSender,
} from '../src/services/mailService.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

class MemoryMailSender implements MailSender {
  readonly isConfigured = true;
  readonly sent: MailMessage[] = [];

  async sendMail(message: MailMessage) {
    this.sent.push(message);
    return { sent: true };
  }
}

describe('Stage 16: Email Invites, Account Activation & Password Reset/Change', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('supports user invite -> pending login blocked -> resend invalidates old token -> activate -> single-use', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      APP_BASE_URL: 'https://tms.corp.local',
      RATE_LIMIT_MAX: '0',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const mailer = new MemoryMailSender();
    const app = await buildApp({ config, dbHandle, mailSender: mailer });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@corp.local',
        password: 'AdminPassword123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    // Invite a new tester
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: adminCookie },
      payload: {
        email: 'new.qa@corp.local',
        displayName: 'New QA',
        role: 'tester',
      },
    });
    expect(inviteRes.statusCode).toBe(201);
    const inviteBody = inviteRes.json();
    expect(inviteBody.emailSent).toBe(true);
    expect(inviteBody.user.isActive).toBe(false);
    expect(inviteBody.inviteUrl).toContain('https://tms.corp.local/activate?token=');
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]!.to).toBe('new.qa@corp.local');

    const oldToken = new URL(inviteBody.inviteUrl).searchParams.get('token')!;
    expect(oldToken.length).toBeGreaterThan(20);

    // Raw token is NEVER stored in DB, only its SHA-256 hash
    const dbTokens = await dbHandle.db.selectFrom('auth_tokens').selectAll().execute();
    expect(dbTokens).toHaveLength(1);
    expect(dbTokens[0]!.token_hash).toBe(hashSessionToken(oldToken));
    expect(dbTokens[0]!.token_hash).not.toBe(oldToken);

    // Pending user cannot log in before activation
    const pendingLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'new.qa@corp.local', password: 'SomePassword123!' },
    });
    expect(pendingLogin.statusCode).toBe(401);

    // Resend invite -> invalidates old token
    const resendRes = await app.inject({
      method: 'POST',
      url: `/api/v1/users/${inviteBody.user.id}/resend-invite`,
      headers: { cookie: adminCookie },
    });
    expect(resendRes.statusCode).toBe(200);
    const newToken = new URL(resendRes.json().inviteUrl).searchParams.get('token')!;
    expect(newToken).not.toBe(oldToken);

    const inspectOld = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/token-info?token=${encodeURIComponent(oldToken)}&purpose=invite`,
    });
    expect(inspectOld.json()).toEqual({ valid: false });

    const inspectNew = await app.inject({
      method: 'GET',
      url: `/api/v1/auth/token-info?token=${encodeURIComponent(newToken)}&purpose=invite`,
    });
    expect(inspectNew.json()).toEqual({
      valid: true,
      email: 'new.qa@corp.local',
      displayName: 'New QA',
    });

    // Activate account with new token
    const activateRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/activate',
      payload: { token: newToken, password: 'QaUserPass123!' },
    });
    expect(activateRes.statusCode).toBe(200);
    expect(activateRes.json().user.isActive).toBe(true);
    expect(extractCookie(activateRes.headers['set-cookie'])).toContain('testfed_session=');

    // Token is single-use
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/activate',
      payload: { token: newToken, password: 'AnotherPass123!' },
    });
    expect(reuseRes.statusCode).toBe(400);

    // Activated user can log in normally
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'new.qa@corp.local', password: 'QaUserPass123!' },
    });
    expect(loginRes.statusCode).toBe(200);
  });

  it('supports forgot-password (anti-enumeration), reset-password (revokes sessions), and self-service change-password', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      APP_BASE_URL: 'https://tms.corp.local',
      RATE_LIMIT_MAX: '0',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);

    const mailer = new MemoryMailSender();
    const app = await buildApp({ config, dbHandle, mailSender: mailer });

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@corp.local',
        password: 'AdminPassword123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'qa@corp.local',
        password: 'InitialPass123!',
        displayName: 'QA User',
        role: 'tester',
      },
    });

    // Log in to create an existing session
    const login1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'qa@corp.local', password: 'InitialPass123!' },
    });
    const oldSessionCookie = extractCookie(login1.headers['set-cookie']);

    // Unknown email still returns 200 and sends 0 emails (anti-enumeration)
    const unknownForgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'nobody@corp.local' },
    });
    expect(unknownForgot.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(0);

    // Known email sends reset link
    const knownForgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'qa@corp.local' },
    });
    expect(knownForgot.statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    const urlMatch = mailer.sent[0]!.text.match(/https:\/\/tms\.corp\.local\/reset-password\?token=\S+/);
    expect(urlMatch).not.toBeNull();
    const resetToken = new URL(urlMatch![0]).searchParams.get('token')!;

    // Reset password
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: { token: resetToken, password: 'ResetPass456!' },
    });
    expect(resetRes.statusCode).toBe(200);
    const sessionAfterReset = extractCookie(resetRes.headers['set-cookie']);

    // Old session was revoked
    const oldMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: oldSessionCookie },
    });
    expect(oldMe.json().user).toBeNull();

    // Wrong current password rejected on change-password
    const badChange = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { cookie: sessionAfterReset },
      payload: { currentPassword: 'WrongPassword!', newPassword: 'FinalPass789!' },
    });
    expect(badChange.statusCode).toBe(400);

    // Valid change-password succeeds and rotates session
    const okChange = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { cookie: sessionAfterReset },
      payload: { currentPassword: 'ResetPass456!', newPassword: 'FinalPass789!' },
    });
    expect(okChange.statusCode).toBe(200);
    const sessionAfterChange = extractCookie(okChange.headers['set-cookie']);
    expect(sessionAfterChange).not.toBe(sessionAfterReset);

    // Old reset session was revoked, new session works
    const staleMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sessionAfterReset },
    });
    expect(staleMe.json().user).toBeNull();

    const freshMe = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: sessionAfterChange },
    });
    expect(freshMe.json().user?.email).toBe('qa@corp.local');
  });

  it('works in air-gapped mode without SMTP (copyable links) and enforces admin RBAC', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'multi-user',
      SMTP_HOST: '',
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
        password: 'AdminPassword123!',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    // Invite without SMTP returns emailSent: false and a usable inviteUrl
    const inviteRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: adminCookie },
      payload: {
        email: 'lead@corp.local',
        displayName: 'QA Lead',
        role: 'lead',
      },
    });
    expect(inviteRes.statusCode).toBe(201);
    expect(inviteRes.json().emailSent).toBe(false);
    expect(inviteRes.json().inviteUrl).toContain('/activate?token=');

    const token = new URL(inviteRes.json().inviteUrl).searchParams.get('token')!;
    const actRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/activate',
      payload: { token, password: 'LeadPassword123!' },
    });
    const leadCookie = extractCookie(actRes.headers['set-cookie']);

    // Non-admin (lead) cannot invite or generate reset links
    const forbiddenInvite = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: leadCookie },
      payload: { email: 'x@corp.local', displayName: 'X', role: 'tester' },
    });
    expect(forbiddenInvite.statusCode).toBe(403);

    // Admin can generate reset link for active user without SMTP
    const resetLinkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/users/${inviteRes.json().user.id}/reset-link`,
      headers: { cookie: adminCookie },
    });
    expect(resetLinkRes.statusCode).toBe(200);
    expect(resetLinkRes.json().emailSent).toBe(false);
    expect(resetLinkRes.json().resetUrl).toContain('/reset-password?token=');
  });

  it('SmtpMailSender delivers MIME email over local TCP SMTP with AUTH PLAIN', async () => {
    const receivedCommands: string[] = [];
    let receivedData = '';
    const server = net.createServer((socket) => {
      socket.write('220 mock.smtp.local ESMTP\r\n');
      let buf = '';
      let inData = false;
      socket.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        while (true) {
          const idx = buf.indexOf('\r\n');
          if (idx === -1) break;
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (inData) {
            if (line === '.') {
              inData = false;
              socket.write('250 2.0.0 Ok\r\n');
            } else {
              receivedData += `${line}\n`;
            }
            continue;
          }
          receivedCommands.push(line);
          if (line.startsWith('EHLO')) {
            socket.write('250-mock.smtp.local\r\n250 AUTH PLAIN LOGIN\r\n');
          } else if (line.startsWith('AUTH PLAIN')) {
            socket.write('235 2.7.0 Authentication successful\r\n');
          } else if (line.startsWith('MAIL FROM') || line.startsWith('RCPT TO')) {
            socket.write('250 2.1.5 Ok\r\n');
          } else if (line === 'DATA') {
            inData = true;
            socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          } else if (line === 'QUIT') {
            socket.write('221 2.0.0 Bye\r\n');
            socket.end();
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address() as net.AddressInfo;

    try {
      const cfg = loadConfig({
        DATABASE_URL: ':memory:',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(address.port),
        SMTP_SECURE: 'false',
        SMTP_USER: 'mailer',
        SMTP_PASS: 'secret',
        SMTP_FROM: 'Testfed <noreply@corp.local>',
      });
      const sender = new SmtpMailSender(cfg);
      const email = buildInviteEmail({
        displayName: 'Alice',
        inviteUrl: 'https://tms.corp.local/activate?token=abc123',
        ttlHours: 72,
      });
      const result = await sender.sendMail({ to: 'alice@corp.local', ...email });
      expect(result).toEqual({ sent: true });
      expect(receivedCommands.some((c) => c.startsWith('AUTH PLAIN '))).toBe(true);
      expect(receivedCommands).toContain('MAIL FROM:<noreply@corp.local>');
      expect(receivedCommands).toContain('RCPT TO:<alice@corp.local>');
      expect(receivedData).toContain('Content-Type: multipart/alternative;');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
