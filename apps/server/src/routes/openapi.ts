import type { FastifyInstance } from 'fastify';
import { APP_VERSION } from '@testfed/shared';

export function buildOpenApiDocument() {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Testfed REST API',
      version: APP_VERSION,
      description:
        'Self-hosted Test Management System (TMS) REST API for test libraries, runs, plans, CI automation ingest (Playwright JSON, JUnit XML, Allure JSON), issue trackers, and backups.',
    },
    servers: [{ url: '/api/v1', description: 'Current Testfed instance' }],
    components: {
      securitySchemes: {
        SessionCookie: {
          type: 'apiKey',
          in: 'cookie',
          name: 'testfed_session',
        },
        ProjectApiToken: {
          type: 'http',
          scheme: 'bearer',
          description: 'Project-scoped API token (tf_...) for CI automation ingest',
        },
      },
    },
    paths: {
      '/health': {
        get: {
          summary: 'Health check',
          tags: ['System'],
          responses: { '200': { description: 'Service status, version, DB dialect, auth mode' } },
        },
      },
      '/openapi.json': {
        get: {
          summary: 'OpenAPI 3.1 specification',
          tags: ['System'],
          responses: { '200': { description: 'OpenAPI JSON document' } },
        },
      },
      '/search': {
        get: {
          summary: 'Global search across projects, test items, runs, and plans (Cmd+K)',
          tags: ['Collaboration'],
          security: [{ SessionCookie: [] }],
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 8 } },
          ],
          responses: { '200': { description: 'Grouped search hits respecting RBAC' } },
        },
      },
      '/projects': {
        get: {
          summary: 'List accessible projects',
          tags: ['Projects'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Project list with counts' } },
        },
        post: {
          summary: 'Create a project',
          tags: ['Projects'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created project' } },
        },
      },
      '/projects/{projectId}/dashboard': {
        get: {
          summary: 'Project QA & CI KPI dashboard',
          tags: ['Projects'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Coverage, runs, CI summary, and linked issues' } },
        },
      },
      '/projects/{projectId}/items': {
        get: {
          summary: 'List and filter test cases & checklists (supports suiteId, kind, priority, tag, q, cfKey/cfValue)',
          tags: ['Repository'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Paginated test items' } },
        },
        post: {
          summary: 'Create a test case or checklist (supports steps with sharedStepId and customFields)',
          tags: ['Repository'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created test item detail' } },
        },
      },
      '/items/{itemId}/comments': {
        get: {
          summary: 'List comments on a test item',
          tags: ['Collaboration'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Comment thread' } },
        },
        post: {
          summary: 'Post a comment on a test item',
          tags: ['Collaboration'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created comment' } },
        },
      },
      '/projects/{projectId}/shared-steps': {
        get: {
          summary: 'List project shared steps',
          tags: ['Library'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Shared step blocks' } },
        },
        post: {
          summary: 'Create a reusable shared step block',
          tags: ['Library'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created shared step' } },
        },
      },
      '/projects/{projectId}/custom-fields': {
        get: {
          summary: 'List project custom field definitions',
          tags: ['Library'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Custom field definitions' } },
        },
        post: {
          summary: 'Create a project custom field (text, select, url, boolean)',
          tags: ['Library'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created custom field' } },
        },
      },
      '/projects/{projectId}/runs': {
        get: {
          summary: 'List test runs for a project',
          tags: ['Runs'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Test runs with stats' } },
        },
        post: {
          summary: 'Create a test run (snapshots cases & expands shared steps)',
          tags: ['Runs'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created test run detail' } },
        },
      },
      '/projects/{projectId}/runs/compare': {
        get: {
          summary: 'Compare two test runs (regressions, fixes, added/removed)',
          tags: ['Runs'],
          security: [{ SessionCookie: [] }],
          parameters: [
            { name: 'baseRunId', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'targetRunId', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Run comparison diff' } },
        },
      },
      '/runs/{runId}/shares': {
        get: {
          summary: 'List active public report share links for a run',
          tags: ['Collaboration'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Active share links' } },
        },
        post: {
          summary: 'Create a public read-only HTML report link (/r/{token})',
          tags: ['Collaboration'],
          security: [{ SessionCookie: [] }],
          responses: { '201': { description: 'Created share link' } },
        },
      },
      '/projects/{projectId}/automation/ingest': {
        post: {
          summary: 'Ingest CI test results (Playwright JSON, JUnit XML, Allure JSON, or normalized JSON)',
          tags: ['CI Automation'],
          security: [{ ProjectApiToken: [] }, { SessionCookie: [] }],
          parameters: [
            { name: 'ciProvider', in: 'query', schema: { type: 'string' } },
            { name: 'title', in: 'query', schema: { type: 'string' } },
            { name: 'branch', in: 'query', schema: { type: 'string' } },
            { name: 'buildNumber', in: 'query', schema: { type: 'string' } },
            { name: 'linkedRunId', in: 'query', schema: { type: 'string' } },
            { name: 'autoMarkAutomated', in: 'query', schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': { description: 'Playwright JSON, Allure JSON, or Testfed ingest payload' },
              'application/xml': { description: 'Raw JUnit XML report (Pytest, Jest, Vitest, Cypress, Go, Java)' },
            },
          },
          responses: { '201': { description: 'Ingested automation run and matched case codes' } },
        },
      },
      '/projects/{projectId}/automation/github/sync': {
        post: {
          summary: 'Pull latest GitHub Actions workflow runs and ZIP report artifacts',
          tags: ['CI Automation'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Sync summary and imported runs' } },
        },
      },
      '/projects/{projectId}/export/json': {
        get: {
          summary: 'Export project test library as JSON bundle (including customFields)',
          tags: ['Import / Export'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'Testfed JSON export bundle' } },
        },
      },
      '/backup/export': {
        get: {
          summary: 'Download full ZIP backup of database and attachments (Admin only)',
          tags: ['System'],
          security: [{ SessionCookie: [] }],
          responses: { '200': { description: 'ZIP archive' } },
        },
      },
    },
  };
}

export async function registerOpenApiRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/v1/openapi.json', async (_request, reply) => {
    return reply
      .header('Cache-Control', 'public, max-age=300')
      .send(buildOpenApiDocument());
  });
}
