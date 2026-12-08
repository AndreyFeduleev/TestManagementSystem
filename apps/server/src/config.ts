import { z } from 'zod';
import { AuthModeSchema, UserRoleSchema } from '@testfed/shared';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
  AUTH_MODE: AuthModeSchema.default('single-user'),
  DATA_DIR: z.string().min(1).default('./data'),
  DATABASE_URL: z.string().optional().default(''),
  CSV_MAX_MB: z.coerce.number().positive().max(100).default(10),
  ATTACHMENT_MAX_MB: z.coerce.number().positive().max(50).default(5),
  ENCRYPTION_KEY: z.string().optional().default(''),
  INTEGRATION_ALLOWED_HOSTS: z.string().optional().default(''),
  COOKIE_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  SESSION_TTL_HOURS: z.coerce.number().int().positive().default(168),
  ADMIN_EMAIL: z.string().optional().default(''),
  ADMIN_PASSWORD: z.string().optional().default(''),
  ADMIN_NAME: z.string().optional().default('Admin'),
  SSO_DEFAULT_ROLE: UserRoleSchema.default('tester'),
  OIDC_ISSUER_URL: z.string().optional().default(''),
  OIDC_CLIENT_ID: z.string().optional().default(''),
  OIDC_CLIENT_SECRET: z.string().optional().default(''),
  OIDC_REDIRECT_URI: z.string().optional().default(''),
  OIDC_SCOPES: z.string().optional().default('openid profile email'),
  OIDC_BUTTON_LABEL: z.string().optional().default('SSO (OIDC)'),
  LDAP_URL: z.string().optional().default(''),
  LDAP_BIND_DN: z.string().optional().default(''),
  LDAP_BIND_PASSWORD: z.string().optional().default(''),
  LDAP_BASE_DN: z.string().optional().default(''),
  LDAP_USER_FILTER: z
    .string()
    .optional()
    .default('(|(mail={{username}})(uid={{username}})(sAMAccountName={{username}}))'),
  LDAP_EMAIL_ATTR: z.string().optional().default('mail'),
  LDAP_NAME_ATTR: z.string().optional().default('cn'),
  LDAP_BUTTON_LABEL: z.string().optional().default('LDAP / Active Directory'),
  LDAP_TLS_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v !== 'false'),
  TRUST_PROXY: z
    .string()
    .optional()
    .default('false')
    .transform((v): boolean | string => {
      const trimmed = v.trim();
      const lower = trimmed.toLowerCase();
      if (lower === 'true') return true;
      if (lower === 'false' || lower === '') return false;
      return trimmed;
    }),
  RATE_LIMIT_MAX: z.coerce.number().int().min(0).max(100000).default(300),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(0).max(100).default(5),
  LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
  ALLOW_INSECURE_SINGLE_USER: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  APP_BASE_URL: z.string().optional().default(''),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional().default('Testfed <no-reply@testfed.local>'),
  SMTP_TLS_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v !== 'false'),
  INVITE_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
  BACKUP_DIR: z.string().optional().default(''),
  BACKUP_SCHEDULE_HOURS: z.coerce.number().int().min(0).max(720).default(0),
  BACKUP_RETENTION_COUNT: z.coerce.number().int().min(1).max(365).default(14),
  STRICT_PROJECT_MEMBERSHIP: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse({
    PORT: env.PORT,
    HOST: env.HOST,
    AUTH_MODE: env.AUTH_MODE,
    DATA_DIR: env.DATA_DIR,
    DATABASE_URL: env.DATABASE_URL,
    CSV_MAX_MB: env.CSV_MAX_MB,
    ATTACHMENT_MAX_MB: env.ATTACHMENT_MAX_MB,
    ENCRYPTION_KEY: env.ENCRYPTION_KEY,
    INTEGRATION_ALLOWED_HOSTS: env.INTEGRATION_ALLOWED_HOSTS,
    COOKIE_SECURE: env.COOKIE_SECURE,
    SESSION_TTL_HOURS: env.SESSION_TTL_HOURS,
    ADMIN_EMAIL: env.ADMIN_EMAIL,
    ADMIN_PASSWORD: env.ADMIN_PASSWORD,
    ADMIN_NAME: env.ADMIN_NAME,
    SSO_DEFAULT_ROLE: env.SSO_DEFAULT_ROLE,
    OIDC_ISSUER_URL: env.OIDC_ISSUER_URL,
    OIDC_CLIENT_ID: env.OIDC_CLIENT_ID,
    OIDC_CLIENT_SECRET: env.OIDC_CLIENT_SECRET,
    OIDC_REDIRECT_URI: env.OIDC_REDIRECT_URI,
    OIDC_SCOPES: env.OIDC_SCOPES,
    OIDC_BUTTON_LABEL: env.OIDC_BUTTON_LABEL,
    LDAP_URL: env.LDAP_URL,
    LDAP_BIND_DN: env.LDAP_BIND_DN,
    LDAP_BIND_PASSWORD: env.LDAP_BIND_PASSWORD,
    LDAP_BASE_DN: env.LDAP_BASE_DN,
    LDAP_USER_FILTER: env.LDAP_USER_FILTER,
    LDAP_EMAIL_ATTR: env.LDAP_EMAIL_ATTR,
    LDAP_NAME_ATTR: env.LDAP_NAME_ATTR,
    LDAP_BUTTON_LABEL: env.LDAP_BUTTON_LABEL,
    LDAP_TLS_REJECT_UNAUTHORIZED: env.LDAP_TLS_REJECT_UNAUTHORIZED,
    TRUST_PROXY: env.TRUST_PROXY,
    RATE_LIMIT_MAX: env.RATE_LIMIT_MAX,
    LOGIN_MAX_ATTEMPTS: env.LOGIN_MAX_ATTEMPTS,
    LOGIN_LOCKOUT_MINUTES: env.LOGIN_LOCKOUT_MINUTES,
    ALLOW_INSECURE_SINGLE_USER: env.ALLOW_INSECURE_SINGLE_USER,
    APP_BASE_URL: env.APP_BASE_URL,
    SMTP_HOST: env.SMTP_HOST,
    SMTP_PORT: env.SMTP_PORT,
    SMTP_SECURE: env.SMTP_SECURE,
    SMTP_USER: env.SMTP_USER,
    SMTP_PASS: env.SMTP_PASS,
    SMTP_FROM: env.SMTP_FROM,
    SMTP_TLS_REJECT_UNAUTHORIZED: env.SMTP_TLS_REJECT_UNAUTHORIZED,
    INVITE_TTL_HOURS: env.INVITE_TTL_HOURS,
    RESET_TTL_MINUTES: env.RESET_TTL_MINUTES,
    BACKUP_DIR: env.BACKUP_DIR,
    BACKUP_SCHEDULE_HOURS: env.BACKUP_SCHEDULE_HOURS,
    BACKUP_RETENTION_COUNT: env.BACKUP_RETENTION_COUNT,
    STRICT_PROJECT_MEMBERSHIP: env.STRICT_PROJECT_MEMBERSHIP,
  });
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Refuses to start `single-user` mode on a non-loopback interface in production
 * unless explicitly overridden with `ALLOW_INSECURE_SINGLE_USER=true`.
 */
export function assertSafeProductionConfig(
  config: AppConfig,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): void {
  if (
    nodeEnv === 'production' &&
    config.AUTH_MODE === 'single-user' &&
    !LOOPBACK_HOSTS.has(config.HOST.trim().toLowerCase()) &&
    !config.ALLOW_INSECURE_SINGLE_USER
  ) {
    throw new Error(
      `Refusing to start in NODE_ENV=production with AUTH_MODE=single-user bound to HOST=${config.HOST}. ` +
        'Set AUTH_MODE=multi-user for team/server deployments, bind HOST=127.0.0.1, or explicitly set ALLOW_INSECURE_SINGLE_USER=true.',
    );
  }
}
