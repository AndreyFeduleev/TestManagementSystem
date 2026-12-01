import type { FastifyInstance } from 'fastify';
import { CsvImportInputSchema, CsvPreviewInputSchema } from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { parseTestItemsFromCsv } from '../services/csvEngine.js';
import { exportProjectCsv, importProjectCsv } from '../services/csvService.js';

export async function registerCsvRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
): Promise<void> {
  const maxBytes = config.CSV_MAX_MB * 1024 * 1024;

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
    '/api/v1/projects/:projectId/export/csv',
    { preHandler: requirePermission('export.csv') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const { projectKey, csvText } = await exportProjectCsv(
        dbHandle.db,
        request.params.projectId,
        request.query,
      );

      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${projectKey}-export.csv"`)
        .send(csvText);
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/csv/preview',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();

      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const input = CsvPreviewInputSchema.parse(request.body);
      if (Buffer.byteLength(input.csvText, 'utf8') > maxBytes) {
        return reply.code(413).send({
          error: `CSV payload exceeds maximum allowed size of ${config.CSV_MAX_MB} MB`,
        });
      }

      const parsed = parseTestItemsFromCsv(input.csvText, {
        delimiter: input.delimiter,
        columnMap: input.columnMap,
        defaultKind: input.defaultKind,
        defaultSuitePath: input.defaultSuitePath,
        defaultPriority: input.defaultPriority,
        rowMode: input.rowMode,
        defaultChecklistTitle: input.defaultChecklistTitle,
        mergeToDescription: input.mergeToDescription,
        splitMultilineSteps: input.splitMultilineSteps,
      });

      const caseCount = parsed.items.filter((i) => i.kind === 'case').length;
      const checklistCount = parsed.items.filter((i) => i.kind === 'checklist').length;
      const maxPreview = input.maxPreviewItems ?? 100;

      return reply.send({
        detectedDelimiter: parsed.detectedDelimiter,
        headers: parsed.headers,
        sampleRows: parsed.sampleRows,
        suggestedMapping: parsed.suggestedMapping,
        totalRows: parsed.totalRows,
        parsedItemsCount: parsed.items.length,
        caseCount,
        checklistCount,
        previewItems: parsed.items.slice(0, maxPreview),
        warnings: parsed.warnings,
        errors: parsed.errors,
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/import/csv',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = CsvImportInputSchema.parse(request.body);

      if (Buffer.byteLength(input.csvText, 'utf8') > maxBytes) {
        return reply.code(413).send({
          error: `CSV payload exceeds maximum allowed size of ${config.CSV_MAX_MB} MB`,
        });
      }

      const summary = await importProjectCsv(
        dbHandle.db,
        projectId,
        request.currentUser?.id ?? null,
        input,
      );

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'csv.imported',
        entityType: 'project',
        entityId: projectId,
        metadata: summary,
      });

      return reply.code(201).send(summary);
    },
  );
}
