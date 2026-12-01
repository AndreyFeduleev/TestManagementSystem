import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import type { AppConfig } from '../config.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailSendResult {
  sent: boolean;
  error?: string;
}

export interface MailSender {
  readonly isConfigured: boolean;
  sendMail(message: MailMessage): Promise<MailSendResult>;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function extractAddress(mailbox: string): string {
  const match = mailbox.match(/<([^>]+)>/);
  const raw = (match ? match[1] : mailbox) ?? '';
  return raw.replace(/[\r\n<>]/g, '').trim();
}

function encodeUtf8Subject(subject: string): string {
  const clean = stripHeaderBreaks(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function wrapBase64(text: string): string {
  const b64 = Buffer.from(text, 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

function buildMimePayload(from: string, message: MailMessage): string {
  const boundary = `----=_Part_${crypto.randomBytes(12).toString('hex')}`;
  const cleanFrom = stripHeaderBreaks(from);
  const cleanTo = stripHeaderBreaks(message.to);
  const headers = [
    `From: ${cleanFrom}`,
    `To: ${cleanTo}`,
    `Subject: ${encodeUtf8Subject(message.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@testfed.local>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ].join('\r\n');

  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(message.text),
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(message.html),
    `--${boundary}--`,
  ].join('\r\n');

  // RFC 5321 dot-stuffing
  const stuffed = body.replace(/(^|\r\n)\./g, '$1..');
  return `${headers}\r\n\r\n${stuffed}\r\n.`;
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

class SmtpLineReader {
  private buffer = '';
  private lines: string[] = [];
  private waiting: {
    resolve: (res: SmtpResponse) => void;
    reject: (err: Error) => void;
  } | null = null;
  private closed = false;
  private socketError: Error | null = null;

  constructor(private socket: net.Socket | tls.TLSSocket) {
    this.attach(socket);
  }

  attach(socket: net.Socket | tls.TLSSocket): void {
    this.socket = socket;
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      this.buffer += chunk;
      this.flush();
    });
    socket.on('error', (err) => {
      this.socketError = err;
      this.rejectPending(err);
    });
    socket.on('close', () => {
      this.closed = true;
      this.rejectPending(this.socketError ?? new Error('SMTP connection closed unexpectedly'));
    });
    socket.on('timeout', () => {
      const err = new Error('SMTP connection timed out');
      this.socketError = err;
      this.rejectPending(err);
      socket.destroy();
    });
  }

  private rejectPending(err: Error): void {
    if (this.waiting) {
      const { reject } = this.waiting;
      this.waiting = null;
      reject(err);
    }
  }

  private flush(): void {
    while (true) {
      const idx = this.buffer.indexOf('\n');
      if (idx === -1) break;
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      this.lines.push(line);

      // Final line of SMTP reply has space at index 3 (e.g. "250 OK")
      if (/^\d{3}(?: |$)/.test(line) && this.waiting) {
        const code = Number(line.slice(0, 3));
        const collected = this.lines.splice(0, this.lines.length);
        const { resolve } = this.waiting;
        this.waiting = null;
        resolve({ code, lines: collected });
      }
    }
  }

  readResponse(): Promise<SmtpResponse> {
    if (this.socketError) return Promise.reject(this.socketError);
    if (this.closed) return Promise.reject(new Error('SMTP connection closed'));
    return new Promise<SmtpResponse>((resolve, reject) => {
      this.waiting = { resolve, reject };
      this.flush();
    });
  }

  async command(cmd: string, expectedCodes: number[]): Promise<SmtpResponse> {
    const respPromise = this.readResponse();
    this.socket.write(`${cmd}\r\n`, 'utf8');
    const resp = await respPromise;
    if (!expectedCodes.includes(resp.code)) {
      throw new Error(`SMTP error ${resp.code}: ${resp.lines.join(' | ')}`);
    }
    return resp;
  }
}

/**
 * Zero-dependency RFC 5321/5322 SMTP mail sender supporting implicit TLS (465),
 * STARTTLS (587), and AUTH PLAIN / AUTH LOGIN.
 */
export class SmtpMailSender implements MailSender {
  readonly isConfigured = true;

  constructor(private readonly config: AppConfig) {}

  async sendMail(message: MailMessage): Promise<MailSendResult> {
    const host = this.config.SMTP_HOST.trim();
    const port = this.config.SMTP_PORT;
    const timeoutMs = 15_000;

    let socket: net.Socket | tls.TLSSocket | null = null;
    try {
      socket = await new Promise<net.Socket | tls.TLSSocket>((resolve, reject) => {
        const s = this.config.SMTP_SECURE
          ? tls.connect({
              host,
              port,
              rejectUnauthorized: this.config.SMTP_TLS_REJECT_UNAUTHORIZED,
            })
          : net.createConnection({ host, port });

        s.setTimeout(timeoutMs);
        const onConnect = () => {
          s.off('error', onError);
          resolve(s);
        };
        const onError = (err: Error) => {
          s.off('connect', onConnect);
          s.off('secureConnect', onConnect);
          reject(err);
        };
        s.once(this.config.SMTP_SECURE ? 'secureConnect' : 'connect', onConnect);
        s.once('error', onError);
      });

      const reader = new SmtpLineReader(socket);
      const greeting = await reader.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP greeting error ${greeting.code}: ${greeting.lines.join(' ')}`);
      }

      let ehlo = await reader.command('EHLO testfed.local', [250]);
      const supportsStartTls = ehlo.lines.some((l) => /STARTTLS/i.test(l));

      if (!this.config.SMTP_SECURE && supportsStartTls) {
        await reader.command('STARTTLS', [220]);
        socket.removeAllListeners();
        socket = await new Promise<tls.TLSSocket>((resolve, reject) => {
          const tlsSocket = tls.connect({
            socket: socket as net.Socket,
            servername: host,
            rejectUnauthorized: this.config.SMTP_TLS_REJECT_UNAUTHORIZED,
          });
          tlsSocket.setTimeout(timeoutMs);
          tlsSocket.once('secureConnect', () => resolve(tlsSocket));
          tlsSocket.once('error', reject);
        });
        reader.attach(socket);
        ehlo = await reader.command('EHLO testfed.local', [250]);
      }

      if (this.config.SMTP_USER) {
        const authCaps = ehlo.lines.find((l) => /AUTH\s+/i.test(l)) ?? '';
        if (/LOGIN/i.test(authCaps) && !/PLAIN/i.test(authCaps)) {
          await reader.command('AUTH LOGIN', [334]);
          await reader.command(Buffer.from(this.config.SMTP_USER, 'utf8').toString('base64'), [334]);
          await reader.command(Buffer.from(this.config.SMTP_PASS, 'utf8').toString('base64'), [235]);
        } else {
          const token = Buffer.from(
            `\0${this.config.SMTP_USER}\0${this.config.SMTP_PASS}`,
            'utf8',
          ).toString('base64');
          await reader.command(`AUTH PLAIN ${token}`, [235]);
        }
      }

      const mailFrom = extractAddress(this.config.SMTP_FROM);
      const rcptTo = extractAddress(message.to);
      await reader.command(`MAIL FROM:<${mailFrom}>`, [250]);
      await reader.command(`RCPT TO:<${rcptTo}>`, [250, 251]);
      await reader.command('DATA', [354]);
      await reader.command(buildMimePayload(this.config.SMTP_FROM, message), [250]);
      await reader.command('QUIT', [221]).catch(() => {});
      socket.end();

      return { sent: true };
    } catch (err) {
      socket?.destroy();
      return {
        sent: false,
        error: err instanceof Error ? err.message : 'SMTP delivery failed',
      };
    }
  }
}

export class NoopMailSender implements MailSender {
  readonly isConfigured = false;
  async sendMail(): Promise<MailSendResult> {
    return { sent: false };
  }
}

export function createMailSender(config: AppConfig): MailSender {
  if (!config.SMTP_HOST.trim()) {
    return new NoopMailSender();
  }
  return new SmtpMailSender(config);
}

export function buildInviteEmail(params: {
  displayName: string;
  inviteUrl: string;
  ttlHours: number;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.displayName);
  const safeUrl = escapeHtml(params.inviteUrl);
  return {
    subject: 'Testfed — Активация учётной записи / Account Activation',
    text:
      `Здравствуйте, ${params.displayName}!\n\n` +
      `Для вас создана учётная запись в Testfed TMS.\n` +
      `Перейдите по ссылке, чтобы задать пароль и активировать аккаунт (ссылка действует ${params.ttlHours} ч.):\n` +
      `${params.inviteUrl}\n`,
    html:
      `<p>Здравствуйте, <strong>${safeName}</strong>!</p>` +
      `<p>Для вас создана учётная запись в <strong>Testfed TMS</strong>.</p>` +
      `<p><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:6px;">Активировать аккаунт</a></p>` +
      `<p style="color:#64748b;font-size:12px;">Если кнопка не открывается, скопируйте ссылку: ${safeUrl}<br/>Срок действия ссылки: ${params.ttlHours} ч.</p>`,
  };
}

export function buildPasswordResetEmail(params: {
  displayName: string;
  resetUrl: string;
  ttlMinutes: number;
}): { subject: string; text: string; html: string } {
  const safeName = escapeHtml(params.displayName);
  const safeUrl = escapeHtml(params.resetUrl);
  return {
    subject: 'Testfed — Сброс пароля / Password Reset',
    text:
      `Здравствуйте, ${params.displayName}!\n\n` +
      `Получен запрос на сброс пароля в Testfed TMS.\n` +
      `Перейдите по ссылке, чтобы задать новый пароль (ссылка действует ${params.ttlMinutes} мин.):\n` +
      `${params.resetUrl}\n\n` +
      `Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.\n`,
    html:
      `<p>Здравствуйте, <strong>${safeName}</strong>!</p>` +
      `<p>Получен запрос на сброс пароля в <strong>Testfed TMS</strong>.</p>` +
      `<p><a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#4f46e5;color:#ffffff;text-decoration:none;border-radius:6px;">Задать новый пароль</a></p>` +
      `<p style="color:#64748b;font-size:12px;">Ссылка действует ${params.ttlMinutes} мин. Если вы не запрашивали сброс пароля, проигнорируйте это письмо.<br/>${safeUrl}</p>`,
  };
}
