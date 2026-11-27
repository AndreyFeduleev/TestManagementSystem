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
  });
}
