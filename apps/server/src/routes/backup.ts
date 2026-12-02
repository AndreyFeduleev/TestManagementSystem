import type { FastifyInstance } from 'fastify';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import { createBackupArchive } from '../services/backupService.js';

export async function registerBackupRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
): Promise<void> {
  app.get(
    '/api/v1/admin/backup',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const { filename, buffer } = await createBackupArchive(dbHandle, config);

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'system.backup_downloaded',
        entityType: 'system',
        entityId: null,
        metadata: { filename, sizeBytes: buffer.length },
      });

      reply
        .header('Content-Type', 'application/zip')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('Cache-Control', 'no-store');
      return reply.send(buffer);
    },
  );
}
