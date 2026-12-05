import type { FastifyInstance } from 'fastify';
import {
  CreateCustomFieldInputSchema,
  CreateSharedStepInputSchema,
  UpdateCustomFieldInputSchema,
  UpdateSharedStepInputSchema,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { DbHandle } from '../db/connection.js';
import {
  createProjectCustomField,
  createSharedStep,
  deleteProjectCustomField,
  deleteSharedStep,
  listProjectCustomFields,
  listSharedSteps,
  updateProjectCustomField,
  updateSharedStep,
} from '../services/libraryService.js';

export async function registerLibraryRoutes(
  app: FastifyInstance,
  dbHandle: DbHandle,
): Promise<void> {
  // Shared Steps
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/shared-steps',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const sharedSteps = await listSharedSteps(dbHandle.db, request.params.projectId);
      return reply.send({ sharedSteps });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/shared-steps',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const input = CreateSharedStepInputSchema.parse(request.body);
      const sharedStep = await createSharedStep(
        dbHandle.db,
        request.params.projectId,
        request.currentUser?.id ?? null,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'shared_step.created',
        entityType: 'shared_step',
        entityId: sharedStep.id,
        metadata: { projectId: request.params.projectId, title: sharedStep.title },
      });
      return reply.code(201).send({ sharedStep });
    },
  );

  app.patch<{ Params: { stepId: string } }>(
    '/api/v1/shared-steps/:stepId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const input = UpdateSharedStepInputSchema.parse(request.body);
      const sharedStep = await updateSharedStep(dbHandle.db, request.params.stepId, input);
      await assertProjectAccess(dbHandle.db, request.currentUser, sharedStep.projectId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'shared_step.updated',
        entityType: 'shared_step',
        entityId: sharedStep.id,
        metadata: { projectId: sharedStep.projectId, title: sharedStep.title },
      });
      return reply.send({ sharedStep });
    },
  );

  app.delete<{ Params: { stepId: string } }>(
    '/api/v1/shared-steps/:stepId',
    { preHandler: requirePermission('items.write') },
    async (request, reply) => {
      const meta = await deleteSharedStep(dbHandle.db, request.params.stepId);
      await assertProjectAccess(dbHandle.db, request.currentUser, meta.projectId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'shared_step.deleted',
        entityType: 'shared_step',
        entityId: request.params.stepId,
        metadata: { projectId: meta.projectId },
      });
      return reply.send({ ok: true });
    },
  );

  // Project Custom Fields
  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/custom-fields',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const fields = await listProjectCustomFields(dbHandle.db, request.params.projectId);
      return reply.send({ fields });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/custom-fields',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      await assertProjectAccess(dbHandle.db, request.currentUser, request.params.projectId);
      const input = CreateCustomFieldInputSchema.parse(request.body);
      const field = await createProjectCustomField(
        dbHandle.db,
        request.params.projectId,
        input,
      );
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'custom_field.created',
        entityType: 'project_custom_field',
        entityId: field.id,
        metadata: { projectId: request.params.projectId, key: field.fieldKey },
      });
      return reply.code(201).send({ field });
    },
  );

  app.patch<{ Params: { fieldId: string } }>(
    '/api/v1/custom-fields/:fieldId',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const input = UpdateCustomFieldInputSchema.parse(request.body);
      const field = await updateProjectCustomField(dbHandle.db, request.params.fieldId, input);
      await assertProjectAccess(dbHandle.db, request.currentUser, field.projectId);
      return reply.send({ field });
    },
  );

  app.delete<{ Params: { fieldId: string } }>(
    '/api/v1/custom-fields/:fieldId',
    { preHandler: requirePermission('projects.manage') },
    async (request, reply) => {
      const meta = await deleteProjectCustomField(dbHandle.db, request.params.fieldId);
      await assertProjectAccess(dbHandle.db, request.currentUser, meta.projectId);
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'custom_field.deleted',
        entityType: 'project_custom_field',
        entityId: request.params.fieldId,
        metadata: { projectId: meta.projectId },
      });
      return reply.send({ ok: true });
    },
  );
}
