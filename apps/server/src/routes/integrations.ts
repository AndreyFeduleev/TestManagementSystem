import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  CreateIntegrationInputSchema,
  CreateRemoteBugInputSchema,
  CreateRetestRunInputSchema,
  SearchRemoteIssuesInputSchema,
  UpdateIntegrationInputSchema,
  UpdateRemoteIssueStatusInputSchema,
  type IssueTrackerAdapter,
  type TrackerConfig,
} from '@testfed/shared';
import { recordAuditEvent } from '../auth/audit.js';
import { requirePermission } from '../auth/plugin.js';
import { assertProjectAccess } from '../auth/projectAccess.js';
import type { AppConfig } from '../config.js';
import type { DbHandle } from '../db/connection.js';
import type { IntegrationsTable } from '../db/types.js';
import {
  decryptSecret,
  encryptSecret,
  resolveMasterKey,
} from '../services/cryptoService.js';
import { getRunDetail, type RunItemSnapshot } from '../services/runsService.js';
import { validateTrackerBaseUrl } from '../services/trackerSecurity.js';
import { getTrackerAdapter } from '../services/trackers/registry.js';

function serializeIntegration(row: IntegrationsTable) {
  return {
    id: row.id,
    projectId: row.project_id,
    provider: row.provider,
    name: row.name,
    baseUrl: row.base_url,
    authType: row.auth_type,
    defaultProjectKey: row.default_project_key,
    isEnabled: row.is_enabled === 1,
    hasCredentials: Boolean(row.credentials_encrypted),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function buildTrackerConfig(
  row: IntegrationsTable,
  masterKey: Buffer,
): TrackerConfig {
  if (!row.credentials_encrypted) {
    throw new Error('Integration has no stored credentials');
  }
  const credentials = decryptSecret(row.credentials_encrypted, masterKey);
  return {
    provider: row.provider,
    baseUrl: row.base_url,
    authType: row.auth_type === 'basic' ? 'basic' : 'bearer',
    credentials,
    defaultProjectKey: row.default_project_key,
  };
}

export async function registerIntegrationRoutes(
  app: FastifyInstance,
  config: AppConfig,
  dbHandle: DbHandle,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const masterKey = resolveMasterKey(config);

  app.get<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/integrations',
    { preHandler: requirePermission('items.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      await assertProjectAccess(dbHandle.db, request.currentUser, projectId);
      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();
      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const rows = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('project_id', '=', projectId)
        .orderBy('created_at', 'asc')
        .execute();

      return reply.send({ integrations: rows.map(serializeIntegration) });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/integrations',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = CreateIntegrationInputSchema.parse(request.body);

      const project = await dbHandle.db
        .selectFrom('projects')
        .select('id')
        .where('id', '=', projectId)
        .executeTakeFirst();
      if (!project) {
        return reply.code(404).send({ error: 'Project not found' });
      }

      const normalizedUrl = validateTrackerBaseUrl(
        input.baseUrl,
        config.INTEGRATION_ALLOWED_HOSTS,
      );
      const encrypted = encryptSecret(input.credentials, masterKey);
      const now = new Date().toISOString();

      const row: IntegrationsTable = {
        id: crypto.randomUUID(),
        project_id: projectId,
        provider: input.provider,
        name: input.name,
        base_url: normalizedUrl,
        auth_type: input.authType,
        credentials_encrypted: encrypted,
        default_project_key: input.defaultProjectKey,
        is_enabled: input.isEnabled ? 1 : 0,
        created_at: now,
        updated_at: now,
      };

      await dbHandle.db.insertInto('integrations').values(row).execute();
      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'integration.created',
        entityType: 'integration',
        entityId: row.id,
        metadata: { projectId, provider: row.provider, baseUrl: row.base_url },
      });

      return reply.code(201).send({ integration: serializeIntegration(row) });
    },
  );

  app.patch<{ Params: { integrationId: string } }>(
    '/api/v1/integrations/:integrationId',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { integrationId } = request.params;
      const input = UpdateIntegrationInputSchema.parse(request.body);

      const existing = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', integrationId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Integration not found' });
      }

      const updates: {
        name?: string;
        base_url?: string;
        auth_type?: string;
        credentials_encrypted?: string;
        default_project_key?: string;
        is_enabled?: number;
        updated_at: string;
      } = { updated_at: new Date().toISOString() };

      if (input.name !== undefined) updates.name = input.name;
      if (input.baseUrl !== undefined) {
        updates.base_url = validateTrackerBaseUrl(
          input.baseUrl,
          config.INTEGRATION_ALLOWED_HOSTS,
        );
      }
      if (input.authType !== undefined) updates.auth_type = input.authType;
      if (input.credentials !== undefined) {
        updates.credentials_encrypted = encryptSecret(input.credentials, masterKey);
      }
      if (input.defaultProjectKey !== undefined) {
        updates.default_project_key = input.defaultProjectKey;
      }
      if (input.isEnabled !== undefined) {
        updates.is_enabled = input.isEnabled ? 1 : 0;
      }

      await dbHandle.db
        .updateTable('integrations')
        .set(updates)
        .where('id', '=', integrationId)
        .execute();

      const updated = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', integrationId)
        .executeTakeFirstOrThrow();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'integration.updated',
        entityType: 'integration',
        entityId: integrationId,
      });

      return reply.send({ integration: serializeIntegration(updated) });
    },
  );

  app.delete<{ Params: { integrationId: string } }>(
    '/api/v1/integrations/:integrationId',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const { integrationId } = request.params;
      const existing = await dbHandle.db
        .selectFrom('integrations')
        .select('id')
        .where('id', '=', integrationId)
        .executeTakeFirst();

      if (!existing) {
        return reply.code(404).send({ error: 'Integration not found' });
      }

      await dbHandle.db
        .deleteFrom('integrations')
        .where('id', '=', integrationId)
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'integration.deleted',
        entityType: 'integration',
        entityId: integrationId,
      });

      return reply.send({ ok: true });
    },
  );

  app.post<{ Params: { integrationId: string } }>(
    '/api/v1/integrations/:integrationId/test',
    { preHandler: requirePermission('integrations.manage') },
    async (request, reply) => {
      const row = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', request.params.integrationId)
        .executeTakeFirst();

      if (!row) {
        return reply.code(404).send({ error: 'Integration not found' });
      }

      const adapter = getTrackerAdapter(row.provider, fetchFn);
      const result = await adapter.testConnection(buildTrackerConfig(row, masterKey));
      return reply.send(result);
    },
  );

  app.get<{ Params: { integrationId: string } }>(
    '/api/v1/integrations/:integrationId/fields',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const row = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', request.params.integrationId)
        .executeTakeFirst();

      if (!row) {
        return reply.code(404).send({ error: 'Integration not found' });
      }

      const adapter: IssueTrackerAdapter = getTrackerAdapter(row.provider, fetchFn);
      const fields = adapter.getRequiredFields
        ? await adapter.getRequiredFields(buildTrackerConfig(row, masterKey))
        : [];
      return reply.send({ fields });
    },
  );

  app.post<{ Params: { issueLinkId: string } }>(
    '/api/v1/issues/:issueLinkId/sync',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const link = await dbHandle.db
        .selectFrom('issue_links')
        .selectAll()
        .where('id', '=', request.params.issueLinkId)
        .executeTakeFirst();

      if (!link) {
        return reply.code(404).send({ error: 'Issue link not found' });
      }

      const integration = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('project_id', '=', link.project_id)
        .where('provider', '=', link.provider)
        .where('is_enabled', '=', 1)
        .executeTakeFirst();

      if (!integration) {
        return reply.code(400).send({
          error: `No active ${link.provider} integration configured for this project`,
        });
      }

      const adapter = getTrackerAdapter(integration.provider, fetchFn);
      const summary = await adapter.getIssue(
        buildTrackerConfig(integration, masterKey),
        link.external_key,
      );

      const syncedAt = new Date().toISOString();
      await dbHandle.db
        .updateTable('issue_links')
        .set({
          external_url: summary.url,
          cached_title: summary.title,
          cached_status: summary.status,
          synced_at: syncedAt,
        })
        .where('id', '=', link.id)
        .execute();

      return reply.send({
        issueLink: {
          id: link.id,
          provider: link.provider,
          externalKey: link.external_key,
          externalUrl: summary.url,
          cachedTitle: summary.title,
          cachedStatus: summary.status,
        },
      });
    },
  );

  app.post<{ Params: { runItemId: string } }>(
    '/api/v1/run-items/:runItemId/issues/create',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { runItemId } = request.params;
      const input = CreateRemoteBugInputSchema.parse(request.body);

      const runItem = await dbHandle.db
        .selectFrom('run_items')
        .innerJoin('test_runs', 'test_runs.id', 'run_items.run_id')
        .select([
          'run_items.id as id',
          'run_items.run_id as runId',
          'run_items.test_item_id as testItemId',
          'test_runs.project_id as projectId',
        ])
        .where('run_items.id', '=', runItemId)
        .executeTakeFirst();

      if (!runItem) {
        return reply.code(404).send({ error: 'Run item not found' });
      }

      let integrationQuery = dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('project_id', '=', runItem.projectId)
        .where('is_enabled', '=', 1);

      if (input.integrationId) {
        integrationQuery = integrationQuery.where('id', '=', input.integrationId);
      }

      const integration = await integrationQuery.executeTakeFirst();
      if (!integration) {
        return reply.code(400).send({
          error: 'No active YouTrack or Jira integration configured for this project',
        });
      }

      const adapter = getTrackerAdapter(integration.provider, fetchFn);
      const trackerCfg = buildTrackerConfig(integration, masterKey);
      const baseUrl = config.APP_BASE_URL.trim().replace(/\/+$/, '');
      let finalDescription = input.description;
      if (baseUrl && !finalDescription.includes(`/runs/${runItem.runId}`)) {
        finalDescription =
          `${finalDescription.trimEnd()}\n\n---\n` +
          `Testfed Run Result: ${baseUrl}/runs/${runItem.runId}?item=${runItem.id}\n` +
          `Testfed Case: ${baseUrl}/projects/${runItem.projectId}/repository?item=${runItem.testItemId}`;
      }
      const created = await adapter.createIssue(trackerCfg, {
        projectKey: input.projectKey ?? integration.default_project_key ?? undefined,
        title: input.title,
        description: finalDescription,
        customFields: input.customFields,
        ...(integration.provider === 'jira' ? { issueType: input.issueType } : {}),
      });

      const now = new Date().toISOString();
      const linkId = crypto.randomUUID();
      await dbHandle.db
        .insertInto('issue_links')
        .values({
          id: linkId,
          project_id: runItem.projectId,
          test_item_id: runItem.testItemId,
          run_item_id: runItemId,
          provider: integration.provider,
          external_key: created.key,
          external_url: created.url,
          cached_title: created.title,
          cached_status: created.status,
          synced_at: now,
          created_at: now,
        })
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'issue.created_remote',
        entityType: 'issue_link',
        entityId: linkId,
        metadata: { provider: integration.provider, externalKey: created.key },
      });

      return reply.code(201).send({
        issueLink: {
          id: linkId,
          provider: integration.provider,
          externalKey: created.key,
          externalUrl: created.url,
          cachedTitle: created.title,
          cachedStatus: created.status,
        },
      });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/integrations/search-issues',
    { preHandler: requirePermission('runs.read') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = SearchRemoteIssuesInputSchema.parse(request.body);

      const integration = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', input.integrationId)
        .where('project_id', '=', projectId)
        .where('is_enabled', '=', 1)
        .executeTakeFirst();

      if (!integration) {
        return reply.code(404).send({
          error: 'Active integration not found for this project',
        });
      }

      const adapter = getTrackerAdapter(integration.provider, fetchFn);
      if (!adapter.searchIssues) {
        return reply.code(400).send({
          error: `Issue search is not supported for ${integration.provider}`,
        });
      }

      const issues = await adapter.searchIssues(
        buildTrackerConfig(integration, masterKey),
        input.query,
        input.limit,
      );
      return reply.send({ issues });
    },
  );

  app.post<{ Params: { projectId: string } }>(
    '/api/v1/projects/:projectId/runs/from-tracker',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const { projectId } = request.params;
      const input = CreateRetestRunInputSchema.parse(request.body);

      const integration = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('id', '=', input.integrationId)
        .where('project_id', '=', projectId)
        .where('is_enabled', '=', 1)
        .executeTakeFirst();

      if (!integration) {
        return reply.code(404).send({
          error: 'Active integration not found for this project',
        });
      }

      const adapter = getTrackerAdapter(integration.provider, fetchFn);
      const trackerCfg = buildTrackerConfig(integration, masterKey);
      const uniqueKeys = Array.from(new Set(input.issueKeys.map((k) => k.trim()).filter(Boolean)));
      const issues = await Promise.all(
        uniqueKeys.map((key) => adapter.getIssue(trackerCfg, key)),
      );

      const runId = crypto.randomUUID();
      const now = new Date().toISOString();

      await dbHandle.db.transaction().execute(async (trx) => {
        await trx
          .insertInto('test_runs')
          .values({
            id: runId,
            project_id: projectId,
            title: input.title,
            description: `Retest from ${integration.provider}: ${uniqueKeys.join(', ')}`,
            environment: input.environment ?? null,
            status: 'open',
            plan_id: null,
            created_by: request.currentUser?.id ?? null,
            created_at: now,
            closed_at: null,
          })
          .execute();

        for (const issue of issues) {
          const runItemId = crypto.randomUUID();
          const snapshot: RunItemSnapshot = {
            code: issue.key,
            kind: 'case',
            title: issue.title,
            description: issue.description ?? null,
            preconditions: `${integration.provider.toUpperCase()} (${issue.status}) — ${issue.url}`,
            priority: 'high',
            tags: ['retest', integration.provider],
            steps: [
              {
                id: crypto.randomUUID(),
                position: 0,
                action: `Re-test issue ${issue.key}: ${issue.title}`,
                expectedResult: 'Bug no longer reproduces; ready to mark Verified / Closed',
              },
            ],
            checklistItems: [],
          };

          await trx
            .insertInto('run_items')
            .values({
              id: runItemId,
              run_id: runId,
              test_item_id: null,
              snapshot_json: JSON.stringify(snapshot),
              status: 'untested',
              item_results_json: null,
              actual_result: null,
              comment: null,
              executed_by: null,
              executed_at: null,
              result_source: null,
              automation_result_id: null,
              assigned_to: null,
            })
            .execute();

          await trx
            .insertInto('issue_links')
            .values({
              id: crypto.randomUUID(),
              project_id: projectId,
              test_item_id: null,
              run_item_id: runItemId,
              provider: integration.provider,
              external_key: issue.key,
              external_url: issue.url,
              cached_title: issue.title,
              cached_status: issue.status,
              synced_at: now,
              created_at: now,
            })
            .execute();
        }
      });

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'run.created_from_tracker',
        entityType: 'test_run',
        entityId: runId,
        metadata: {
          provider: integration.provider,
          issueKeys: uniqueKeys,
        },
      });

      const detail = await getRunDetail(dbHandle.db, runId);
      return reply.code(201).send(detail);
    },
  );

  app.post<{ Params: { issueLinkId: string } }>(
    '/api/v1/issues/:issueLinkId/status',
    { preHandler: requirePermission('runs.write') },
    async (request, reply) => {
      const input = UpdateRemoteIssueStatusInputSchema.parse(request.body);
      const link = await dbHandle.db
        .selectFrom('issue_links')
        .selectAll()
        .where('id', '=', request.params.issueLinkId)
        .executeTakeFirst();

      if (!link) {
        return reply.code(404).send({ error: 'Issue link not found' });
      }

      const integration = await dbHandle.db
        .selectFrom('integrations')
        .selectAll()
        .where('project_id', '=', link.project_id)
        .where('provider', '=', link.provider)
        .where('is_enabled', '=', 1)
        .executeTakeFirst();

      if (!integration) {
        return reply.code(400).send({
          error: `No active ${link.provider} integration configured for this project`,
        });
      }

      const adapter = getTrackerAdapter(integration.provider, fetchFn);
      if (!adapter.updateIssueStatus) {
        return reply.code(400).send({
          error: `Status updates are not supported for ${integration.provider}`,
        });
      }

      const summary = await adapter.updateIssueStatus(
        buildTrackerConfig(integration, masterKey),
        link.external_key,
        input.status,
        input.comment,
      );

      const syncedAt = new Date().toISOString();
      await dbHandle.db
        .updateTable('issue_links')
        .set({
          external_url: summary.url,
          cached_title: summary.title,
          cached_status: summary.status,
          synced_at: syncedAt,
        })
        .where('id', '=', link.id)
        .execute();

      await recordAuditEvent(dbHandle.db, {
        actorUserId: request.currentUser?.id ?? null,
        action: 'issue.status_updated_remote',
        entityType: 'issue_link',
        entityId: link.id,
        metadata: {
          provider: link.provider,
          externalKey: link.external_key,
          status: summary.status,
        },
      });

      return reply.send({
        issueLink: {
          id: link.id,
          provider: link.provider,
          externalKey: link.external_key,
          externalUrl: summary.url,
          cachedTitle: summary.title,
          cachedStatus: summary.status,
        },
      });
    },
  );
}
