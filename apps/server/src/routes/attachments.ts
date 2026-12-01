import crypto from 'node:crypto';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import {
  ALLOWED_ATTACHMENT_MIMES,
  UploadAttachmentInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { ServiceHttpError } from '../services/repositoryService.js';
import type { StorageAdapter } from '../storage/storageAdapter.js';

const SAFE_INLINE_IMAGES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[\x00-\x1f\x7f"\\]/g, '_').trim();
  return base || 'attachment';
}

function validateAndDecodeAttachment(
  rawBody: unknown,
  maxBytes: number,
): { fileName: string; mimeType: string; buffer: Buffer; ext: string } {
  const input = UploadAttachmentInputSchema.parse(rawBody);
  const mimeType = input.mimeType.toLowerCase();

  if (!(ALLOWED_ATTACHMENT_MIMES as readonly string[]).includes(mimeType)) {
    throw new ServiceHttpError(
      400,
      `Unsupported attachment MIME type: ${mimeType}`,
    );
  }

  const base64Clean = input.dataBase64.includes(',')
    ? input.dataBase64.split(',')[1]!
    : input.dataBase64;
  const buffer = Buffer.from(base64Clean, 'base64');

  if (buffer.length === 0) {
    throw new ServiceHttpError(400, 'Attachment file is empty');
  }
  if (buffer.length > maxBytes) {
    throw new ServiceHttpError(413, 'Attachment exceeds maximum allowed size');
  }

  const fileName = sanitizeFileName(input.fileName);
  const rawExt = path.extname(fileName).toLowerCase().replace(/[^a-z0-9.]/g, '');
  const ext = rawExt.length <= 10 ? rawExt : '';

  return { fileName, mimeType, buffer, ext };
}

export async function registerAttachmentRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
  storage: StorageAdapter,
): Promise<void> {
  const maxBytes = config.ATTACHMENT_MAX_MB * 1024 * 1024;

  app.post<{ Params: { runItemId: string } }>(
    '/api/v1/run-items/:runItemId/attachments',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runItemId } = request.params;
      const runItem = await dbHandle.db
        .selectFrom('run_items')
        .innerJoin('test_runs', 'test_runs.id', 'run_items.run_id')
        .select([
          'run_items.id as id',
          'test_runs.project_id as projectId',
          'test_runs.status as runStatus',
        ])
        .where('run_items.id', '=', runItemId)
        .executeTakeFirst();

      if (!runItem) {
        return reply.code(404).send({ error: 'Run item not found' });
      }
      if (runItem.runStatus === 'closed') {
        return reply.code(400).send({ error: 'Cannot attach files to a closed test run' });
      }

      const { fileName, mimeType, buffer, ext } = validateAndDecodeAttachment(
        request.body,
        maxBytes,
      );

      const id = crypto.randomUUID();
      const storageKey = `${runItem.projectId}/${id}${ext}`;
      const now = new Date().toISOString();

      await storage.put(storageKey, buffer);
      await dbHandle.db
        .insertInto('attachments')
        .values({
          id,
          project_id: runItem.projectId,
          test_item_id: null,
          run_item_id: runItemId,
          file_name: fileName,
          mime_type: mimeType,
          size_bytes: buffer.length,
          storage_key: storageKey,
          uploaded_by: request.currentUser?.id ?? null,
          created_at: now,
        })
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'attachment.uploaded',
        entityType: 'attachment',
        entityId: id,
        metadata: { runItemId, fileName, sizeBytes: buffer.length },
      });

      return reply.code(201).send({
        attachment: {
          id,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          createdAt: now,
          url: `/api/v1/attachments/${id}/content`,
        },
      });
    },
  );

  app.post<{ Params: { itemId: string } }>(
    '/api/v1/items/:itemId/attachments',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const { itemId } = request.params;
      const item = await dbHandle.db
        .selectFrom('test_items')
        .select(['id', 'project_id', 'deleted_at'])
        .where('id', '=', itemId)
        .where('deleted_at', 'is', null)
        .executeTakeFirst();

      if (!item) {
        return reply.code(404).send({ error: 'Test item not found' });
      }

      const { fileName, mimeType, buffer, ext } = validateAndDecodeAttachment(
        request.body,
        maxBytes,
      );

      const id = crypto.randomUUID();
      const storageKey = `${item.project_id}/${id}${ext}`;
      const now = new Date().toISOString();

      await storage.put(storageKey, buffer);
      await dbHandle.db
        .insertInto('attachments')
        .values({
          id,
          project_id: item.project_id,
          test_item_id: itemId,
          run_item_id: null,
          file_name: fileName,
          mime_type: mimeType,
          size_bytes: buffer.length,
          storage_key: storageKey,
          uploaded_by: request.currentUser?.id ?? null,
          created_at: now,
        })
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'attachment.uploaded',
        entityType: 'attachment',
        entityId: id,
        metadata: { itemId, fileName, sizeBytes: buffer.length },
      });

      return reply.code(201).send({
        attachment: {
          id,
          fileName,
          mimeType,
          sizeBytes: buffer.length,
          createdAt: now,
          url: `/api/v1/attachments/${id}/content`,
        },
      });
    },
  );

  app.get<{ Params: { attachmentId: string } }>(
    '/api/v1/attachments/:attachmentId/content',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const row = await dbHandle.db
        .selectFrom('attachments')
        .selectAll()
        .where('id', '=', request.params.attachmentId)
        .executeTakeFirst();

      if (!row) {
        return reply.code(404).send({ error: 'Attachment not found' });
      }
      await assertProjectAccess(dbHandle.db, request.currentUser, row.project_id);

      let data: Buffer;
      try {
        data = await storage.get(row.storage_key);
      } catch {
        return reply.code(404).send({ error: 'Attachment file not found in storage' });
      }
      const disposition = SAFE_INLINE_IMAGES.has(row.mime_type)
        ? 'inline'
        : 'attachment';

      return reply
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Type', row.mime_type)
        .header(
          'Content-Disposition',
          `${disposition}; filename="${row.file_name}"`,
        )
        .send(data);
    },
  );

  app.delete<{ Params: { attachmentId: string } }>(
    '/api/v1/attachments/:attachmentId',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { attachmentId } = request.params;
      const row = await dbHandle.db
        .selectFrom('attachments')
        .selectAll()
        .where('id', '=', attachmentId)
        .executeTakeFirst();

      if (!row) {
        return reply.code(404).send({ error: 'Attachment not found' });
      }

      if (row.run_item_id) {
        const runRow = await dbHandle.db
          .selectFrom('run_items')
          .innerJoin('test_runs', 'test_runs.id', 'run_items.run_id')
          .select('test_runs.status as runStatus')
          .where('run_items.id', '=', row.run_item_id)
          .executeTakeFirst();
        if (runRow?.runStatus === 'closed') {
          return reply.code(400).send({ error: 'Cannot delete attachments from a closed test run' });
        }
      }

      await storage.delete(row.storage_key);
      await dbHandle.db
        .deleteFrom('attachments')
        .where('id', '=', attachmentId)
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'attachment.deleted',
        entityType: 'attachment',
        entityId: attachmentId,
        metadata: { fileName: row.file_name },
      });

      return reply.send({ ok: true });
    },
  );
}
