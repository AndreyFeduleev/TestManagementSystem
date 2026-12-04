import {
  JsonImportInputSchema,
  MarkdownImportInputSchema,
  MarkdownPreviewInputSchema,
  XlsxImportInputSchema,
  XlsxPreviewInputSchema,
} from '@testfed/shared';
import type { FastifyInstance } from 'fastify';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import { recordAuditEvent } from '../auth/audit.js';
import {
  exportProjectJson,
  exportProjectMarkdown,
  importProjectJson,
  importProjectMarkdown,
  previewProjectMarkdown,
} from '../services/formatsService.js';
import { exportProjectXlsx, importProjectXlsx, previewProjectXlsx } from '../services/xlsxService.js';

export async function registerFormatRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
) {
  app.get<{
    Params: { projectId: string };
    Querystring: {
      suiteId?: string;
      kind?: string;
      priority?: string;
      status?: string;
      tag?: string;
      q?: string;
    };
  }>(
    '/api/v1/projects/:projectId/export/json',
    { preHandler: requirePermission('export.csv') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const { projectKey, bundle } = await exportProjectJson(
        dbHandle.db,
        request.params.projectId,
        request.query,
      );

      reply
        .header('Content-Type', 'application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${projectKey.toLowerCase()}-cases.json"`);
      return reply.send(bundle);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/json',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const input = JsonImportInputSchema.parse(request.body);
      const result = await importProjectJson(
        dbHandle.db,
        request.params.projectId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'items.imported_json',
        entityType: 'project',
        entityId: request.params.projectId,
        metadata: {
          mode: input.mode,
          createdCases: result.createdCases,
          createdChecklists: result.createdChecklists,
          updatedItems: result.updatedItems,
          createdSuites: result.createdSuites,
        },
      });

      return reply.code(200).send(result);
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: {
      suiteId?: string;
      kind?: string;
      priority?: string;
      status?: string;
      tag?: string;
      q?: string;
    };
  }>(
    '/api/v1/projects/:projectId/export/markdown',
    { preHandler: requirePermission('export.csv') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const { projectKey, markdownText } = await exportProjectMarkdown(
        dbHandle.db,
        request.params.projectId,
        request.query,
      );

      reply
        .header('Content-Type', 'text/markdown; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${projectKey.toLowerCase()}-cases.md"`);
      return reply.send(markdownText);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/markdown/preview',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const input = MarkdownPreviewInputSchema.parse(request.body);
      const preview = previewProjectMarkdown(input.markdownText);
      return reply.send(preview);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/markdown',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const input = MarkdownImportInputSchema.parse(request.body);
      const result = await importProjectMarkdown(
        dbHandle.db,
        request.params.projectId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'items.imported_markdown',
        entityType: 'project',
        entityId: request.params.projectId,
        metadata: {
          mode: input.mode,
          createdCases: result.createdCases,
          createdChecklists: result.createdChecklists,
          updatedItems: result.updatedItems,
          createdSuites: result.createdSuites,
        },
      });

      return reply.code(200).send(result);
    },
  );

  app.get<{
    Params: { projectId: string };
    Querystring: {
      suiteId?: string;
      kind?: string;
      priority?: string;
      status?: string;
      tag?: string;
      q?: string;
    };
  }>(
    '/api/v1/projects/:projectId/export/xlsx',
    { preHandler: requirePermission('export.csv') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const { projectKey, buffer } = await exportProjectXlsx(
        dbHandle.db,
        request.params.projectId,
        request.query,
      );

      reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header(
          'Content-Disposition',
          `attachment; filename="${projectKey.toLowerCase()}-cases.xlsx"`,
        );
      return reply.send(buffer);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/xlsx/preview',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', request.params.projectId)
        .executeTakeFirst();

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const input = XlsxPreviewInputSchema.parse(request.body);
      const maxBytes = config.CSV_MAX_MB * 1024 * 1024;
      const preview = await previewProjectXlsx(input, maxBytes);
      return reply.code(200).send(preview);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/xlsx',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const input = XlsxImportInputSchema.parse(request.body);
      const maxBytes = config.CSV_MAX_MB * 1024 * 1024;
      const result = await importProjectXlsx(
        dbHandle.db,
        request.params.projectId,
        request.currentUser?.id ?? null,
        input,
        maxBytes,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'items.imported_xlsx',
        entityType: 'project',
        entityId: request.params.projectId,
        metadata: {
          mode: input.mode,
          createdCases: result.createdCases,
          createdChecklists: result.createdChecklists,
          updatedItems: result.updatedItems,
          createdSuites: result.createdSuites,
        },
      });

      return reply.code(200).send(result);
    },
  );
}
