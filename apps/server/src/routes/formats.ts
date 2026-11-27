import { JsonImportInputSchema } from '@testfed/shared';
import type { FastifyInstance } from 'fastify';
import type { DbHandle } from '../db/connection.js';
import { requirePermission } from '../auth/plugin.js';
import { recordAuditEvent } from '../auth/audit.js';
import {
  exportProjectJson,
  exportProjectMarkdown,
  importProjectJson,
} from '../services/formatsService.js';

export async function registerFormatRoutes(app: FastifyInstance, dbHandle: DbHandle) {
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
}
