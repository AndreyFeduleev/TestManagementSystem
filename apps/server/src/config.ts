import { z } from 'zod';
import { AuthModeSchema } from '@testfed/shared';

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
  });
}
