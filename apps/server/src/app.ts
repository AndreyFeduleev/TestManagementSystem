import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import { sql } from 'kysely';
import { ZodError } from 'zod';
import { APP_VERSION, type HealthResponse } from '@testfed/shared';
import { ensureBootstrapUser } from './auth/bootstrap.js';
import type { LoginLockoutGuard } from './auth/loginGuard.js';
import { registerAuthPlugin } from './auth/plugin.js';
import type { AppConfig } from './config.js';
import type { DbHandle } from './db/connection.js';
import { registerAttachmentRoutes } from './routes/attachments.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerAutomationRoutes } from './routes/automation.js';
import { registerBackupRoutes } from './routes/backup.js';
import { registerCollaborationRoutes } from './routes/collaboration.js';
import { registerLibraryRoutes } from './routes/library.js';
import { registerOpenApiRoutes } from './routes/openapi.js';
import { registerCsvRoutes } from './routes/csv.js';
import { registerFormatRoutes } from './routes/formats.js';
import { registerIntegrationRoutes } from './routes/integrations.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerRunRoutes } from './routes/runs.js';
import { registerSuiteRoutes } from './routes/suites.js';
import { registerTestItemRoutes } from './routes/testItems.js';
import { registerUserRoutes } from './routes/users.js';
import { ServiceHttpError } from './services/repositoryService.js';
import { LocalDiskStorage, type StorageAdapter } from './storage/storageAdapter.js';
import {
  defaultLdapAuthenticate,
  type LdapAuthenticator,
} from './services/ssoService.js';
import { createMailSender, type MailSender } from './services/mailService.js';

export interface BuildAppOptions {
  config: AppConfig;
  dbHandle: DbHandle;
  logger?: boolean;
  webDistDir?: string;
  trackerFetch?: typeof fetch;
  storage?: StorageAdapter;
  ssoFetch?: typeof fetch;
  ldapAuthenticator?: LdapAuthenticator;
  loginGuard?: LoginLockoutGuard;
  mailSender?: MailSender;
}

export async function buildApp({
  config,
  dbHandle,
  logger = false,
  webDistDir,
  trackerFetch = fetch,
  storage,
  ssoFetch = fetch,
  ldapAuthenticator = defaultLdapAuthenticate,
  loginGuard,
  mailSender,
}: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger,
    trustProxy: config.TRUST_PROXY,
    bodyLimit: Math.ceil(
      (Math.max(config.CSV_MAX_MB, config.ATTACHMENT_MAX_MB * 1.5) + 2) * 1024 * 1024,
    ),
  });

  await ensureBootstrapUser(dbHandle.db, config);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    },
    referrerPolicy: { policy: 'same-origin' },
    hsts: config.COOKIE_SECURE ? { maxAge: 31536000, includeSubDomains: true } : false,
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      return reply.code(400).send({
        error: 'Validation error',
        details: error.flatten(),
      });
    }
    if (error instanceof ServiceHttpError) {
      return reply.code(error.statusCode).send({
        error: error.message,
        ...(error.details ? { details: error.details } : {}),
      });
    }
    throw error;
  });

  await registerAuthPlugin(app, config, dbHandle);

  app.get('/api/v1/health', async (_request, reply): Promise<HealthResponse> => {
    await sql`SELECT 1`.execute(dbHandle.db);
    return reply.send({
      status: 'ok',
      version: APP_VERSION,
      dbDialect: dbHandle.dialect,
      authMode: config.AUTH_MODE,
    });
  });

  const resolvedMailSender = mailSender ?? createMailSender(config);

  await registerAuthRoutes(app, config, dbHandle, {
    ssoFetch,
    ldapAuthenticator,
    loginGuard,
    mailSender: resolvedMailSender,
  });
  await registerUserRoutes(app, dbHandle, config, resolvedMailSender);
  await registerProjectRoutes(app, dbHandle);
  await registerSuiteRoutes(app, dbHandle);
  await registerTestItemRoutes(app, dbHandle);
  await registerCsvRoutes(app, config, dbHandle);
  await registerFormatRoutes(app, config, dbHandle);
  await registerRunRoutes(app, dbHandle, config, trackerFetch);
  await registerIntegrationRoutes(app, config, dbHandle, trackerFetch);
  const resolvedStorage =
    storage ?? new LocalDiskStorage(path.join(config.DATA_DIR, 'uploads'));
  await registerAttachmentRoutes(app, config, dbHandle, resolvedStorage);
  await registerAutomationRoutes(app, config, dbHandle, resolvedStorage, trackerFetch);
  await registerBackupRoutes(app, config, dbHandle);
  await registerCollaborationRoutes(app, dbHandle);
  await registerLibraryRoutes(app, dbHandle);
  await registerOpenApiRoutes(app);

  const resolvedDist =
    webDistDir ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

  if (fs.existsSync(path.join(resolvedDist, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: resolvedDist,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  return app;
}
