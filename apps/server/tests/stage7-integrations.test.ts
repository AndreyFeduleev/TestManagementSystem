import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { decryptSecret, encryptSecret } from '../src/services/cryptoService.js';
import { validateTrackerBaseUrl } from '../src/services/trackerSecurity.js';
import { YouTrackAdapter } from '../src/services/trackers/youtrackAdapter.js';

function extractSessionCookie(setCookieHeader: string | string[] | undefined): string {
  const raw = Array.isArray(setCookieHeader) ? setCookieHeader[0] : setCookieHeader;
  if (!raw) throw new Error('Missing set-cookie header');
  return raw.split(';')[0]!;
}

describe('Stage 7: Live YouTrack & Jira Integrations + Crypto & SSRF Guard', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('encrypts and decrypts secrets with AES-256-GCM and enforces host allowlist', () => {
    const key = crypto.randomBytes(32);
    const enc1 = encryptSecret('perm:secret-token', key);
    const enc2 = encryptSecret('perm:secret-token', key);

    expect(enc1).not.toBe(enc2);
    expect(decryptSecret(enc1, key)).toBe('perm:secret-token');
    expect(decryptSecret(enc2, key)).toBe('perm:secret-token');

    const tampered = enc1.slice(0, -2) + 'ff';
    expect(() => decryptSecret(tampered, key)).toThrow();

    expect(validateTrackerBaseUrl('https://yt.company.local/', 'yt.company.local')).toBe(
      'https://yt.company.local',
    );
    expect(() => validateTrackerBaseUrl('ftp://yt.company.local', '')).toThrow(/http or https/);
    expect(() =>
      validateTrackerBaseUrl('https://169.254.169.254', 'yt.company.local'),
    ).toThrow(/INTEGRATION_ALLOWED_HOSTS/);
  });

  it('supports YouTrack testConnection, 1-click bug creation, and status sync', async () => {
    let ytStatus = 'Open';
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      expect(auth).toBe('Bearer perm:yt-token');

      if (url.includes('/api/users/me')) {
        return new Response(JSON.stringify({ id: '1', name: 'QA Bot' }), { status: 200 });
      }
      if (url.includes('/api/admin/projects')) {
        return new Response(
          JSON.stringify([{ id: '0-1', shortName: 'APP' }]),
          { status: 200 },
        );
      }
      if (url.includes('/api/issues?') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as { summary: string };
        return new Response(
          JSON.stringify({
            idReadable: 'APP-99',
            summary: body.summary,
            customFields: [{ name: 'State', value: { name: 'Open' } }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/issues/APP-99')) {
        return new Response(
          JSON.stringify({
            idReadable: 'APP-99',
            summary: 'Login crashes on submit',
            customFields: [{ name: 'State', value: { name: ytStatus } }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, trackerFetch: mockFetch });

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'WEB', name: 'Web' },
    });
    const projectId = proj.json().project.id as string;

    // Create YouTrack integration
    const intRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      payload: {
        provider: 'youtrack',
        name: 'Company YouTrack',
        baseUrl: 'https://yt.company.local',
        authType: 'bearer',
        credentials: 'perm:yt-token',
        defaultProjectKey: 'APP',
      },
    });
    expect(intRes.statusCode).toBe(201);
    const integrationId = intRes.json().integration.id as string;
    expect(JSON.stringify(intRes.json())).not.toContain('perm:yt-token');

    // Test connection
    const testRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/${integrationId}/test`,
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json()).toEqual({ ok: true, message: 'Connected as QA Bot' });

    // Create item + run
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { kind: 'case', title: 'Login flow' },
    });
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Smoke', itemIds: [itemRes.json().item.id] },
    });
    const runItemId = runRes.json().items[0].id as string;

    // 1-click bug creation
    const bugRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      payload: {
        integrationId,
        title: '[WEB-1] Login crashes on submit',
        description: 'Steps to reproduce...',
      },
    });
    expect(bugRes.statusCode).toBe(201);
    expect(bugRes.json().issueLink).toMatchObject({
      provider: 'youtrack',
      externalKey: 'APP-99',
      externalUrl: 'https://yt.company.local/issue/APP-99',
      cachedStatus: 'Open',
    });
    const issueLinkId = bugRes.json().issueLink.id as string;

    // Sync updated status
    ytStatus = 'Fixed';
    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/v1/issues/${issueLinkId}/sync`,
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().issueLink.cachedStatus).toBe('Fixed');

    await app.close();
  });

  it('supports Jira Basic/Bearer auth, 1-click bug creation, sync, and RBAC', async () => {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      expect(auth).toBe(
        `Basic ${Buffer.from('qa@company.local:jira-api-token').toString('base64')}`,
      );

      if (url.includes('/rest/api/2/myself')) {
        return new Response(JSON.stringify({ displayName: 'Jira Admin' }), { status: 200 });
      }
      if (url.endsWith('/rest/api/2/issue') && init?.method === 'POST') {
        return new Response(JSON.stringify({ key: 'JIRA-501' }), { status: 201 });
      }
      if (url.includes('/rest/api/2/issue/JIRA-501')) {
        return new Response(
          JSON.stringify({
            key: 'JIRA-501',
            fields: { summary: 'Button broken', status: { name: 'In Progress' } },
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, trackerFetch: mockFetch });

    const setup = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@testfed.local',
        password: 'AdminPassword123',
        displayName: 'Admin',
      },
    });
    const adminCookie = extractSessionCookie(setup.headers['set-cookie']);

    await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { cookie: adminCookie },
      payload: {
        email: 'tester@testfed.local',
        password: 'TesterPassword123',
        displayName: 'Tester',
        role: 'tester',
      },
    });
    const testerLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'tester@testfed.local', password: 'TesterPassword123' },
    });
    const testerCookie = extractSessionCookie(testerLogin.headers['set-cookie']);

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'MOB', name: 'Mobile' },
    });
    const projectId = proj.json().project.id as string;

    // Tester cannot create integration (403)
    const testerCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      headers: { cookie: testerCookie },
      payload: {
        provider: 'jira',
        name: 'Jira',
        baseUrl: 'https://jira.company.local',
        authType: 'basic',
        credentials: 'qa@company.local:jira-api-token',
        defaultProjectKey: 'JIRA',
      },
    });
    expect(testerCreate.statusCode).toBe(403);

    // Admin creates Jira integration
    const adminCreate = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      headers: { cookie: adminCookie },
      payload: {
        provider: 'jira',
        name: 'Company Jira',
        baseUrl: 'https://jira.company.local',
        authType: 'basic',
        credentials: 'qa@company.local:jira-api-token',
        defaultProjectKey: 'JIRA',
      },
    });
    expect(adminCreate.statusCode).toBe(201);
    const integrationId = adminCreate.json().integration.id as string;

    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: testerCookie },
      payload: { kind: 'case', title: 'Checkout button' },
    });
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: testerCookie },
      payload: { title: 'Regression', itemIds: [itemRes.json().item.id] },
    });
    const runItemId = runRes.json().items[0].id as string;

    // Tester can create remote bug in Jira and sync its status
    const bugRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      headers: { cookie: testerCookie },
      payload: {
        integrationId,
        title: '[MOB-1] Button broken',
        description: 'Does not respond',
      },
    });
    expect(bugRes.statusCode).toBe(201);
    expect(bugRes.json().issueLink.externalKey).toBe('JIRA-501');

    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/v1/issues/${bugRes.json().issueLink.id}/sync`,
      headers: { cookie: testerCookie },
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().issueLink.cachedStatus).toBe('In Progress');

    await app.close();
  });

  it('supports PATCH/DELETE integrations, 404 on unknown project, manual issue auto-enrichment, and error snippets', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/api/users/me')) {
        return new Response(JSON.stringify({ error: 'Invalid token' }), { status: 401 });
      }
      if (url.includes('/api/issues/APP-77')) {
        return new Response(
          JSON.stringify({
            idReadable: 'APP-77',
            summary: 'Crash on export',
            customFields: [{ name: 'State', value: { name: 'Verified' } }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, trackerFetch: mockFetch });

    // Unknown project returns 404
    const missingProj = await app.inject({
      method: 'GET',
      url: '/api/v1/projects/non-existent/integrations',
    });
    expect(missingProj.statusCode).toBe(404);

    const proj = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'ENR', name: 'Enrich' },
    });
    const projectId = proj.json().project.id as string;

    const intRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      payload: {
        provider: 'youtrack',
        name: 'YT',
        baseUrl: 'https://yt.company.local',
        authType: 'bearer',
        credentials: 'perm:bad-token',
        defaultProjectKey: 'APP',
      },
    });
    const integrationId = intRes.json().integration.id as string;

    // Test connection includes response error snippet
    const testRes = await app.inject({
      method: 'POST',
      url: `/api/v1/integrations/${integrationId}/test`,
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json().ok).toBe(false);
    expect(testRes.json().message).toContain('HTTP 401');
    expect(testRes.json().message).toContain('Invalid token');

    // Manual issue link auto-enriches from active YouTrack integration
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { kind: 'case', title: 'Export CSV' },
    });
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Run 1', itemIds: [itemRes.json().item.id] },
    });
    const runItemId = runRes.json().items[0].id as string;

    const manualLinkRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues`,
      payload: { provider: 'youtrack', externalKey: 'APP-77' },
    });
    expect(manualLinkRes.statusCode).toBe(201);
    expect(manualLinkRes.json().issueLink).toMatchObject({
      externalKey: 'APP-77',
      externalUrl: 'https://yt.company.local/issue/APP-77',
      cachedTitle: 'Crash on export',
      cachedStatus: 'Verified',
    });

    // PATCH integration (disable) & DELETE integration
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/integrations/${integrationId}`,
      payload: { isEnabled: false, name: 'YT Disabled' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().integration.isEnabled).toBe(false);
    expect(patchRes.json().integration.name).toBe('YT Disabled');

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/integrations/${integrationId}`,
    });
    expect(delRes.statusCode).toBe(200);

    await app.close();
  });

  it('YouTrackAdapter falls back to /api/issues for field metadata when admin endpoint returns 403 and preserves exact $type on createIssue', async () => {
    let capturedCreateBody: Record<string, unknown> | null = null;
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/api/admin/projects/QA')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.includes('/api/admin/projects?')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.includes('/api/issues?query=') && url.includes('project(id,shortName)')) {
        return new Response(JSON.stringify([{ project: { id: '0-1', shortName: 'QA' } }]), {
          status: 200,
        });
      }
      if (url.includes('/api/admin/projects/0-1/customFields')) {
        return new Response('Forbidden', { status: 403 });
      }
      if (url.includes('/api/issues?query=') && url.includes('projectCustomField')) {
        return new Response(
          JSON.stringify([
            {
              customFields: [
                {
                  $type: 'StateIssueCustomField',
                  name: 'State',
                  projectCustomField: {
                    canBeEmpty: false,
                    defaultValues: [{ name: 'Backlog' }],
                    field: { name: 'State', fieldType: { id: 'state[1]', valueType: 'state' } },
                    bundle: { values: [{ name: 'Backlog' }, { name: 'In Progress' }] },
                  },
                },
                {
                  $type: 'MultiEnumIssueCustomField',
                  name: 'System',
                  projectCustomField: {
                    canBeEmpty: false,
                    field: { name: 'System', fieldType: { id: 'enum[*]', valueType: 'enum' } },
                    bundle: { values: [{ name: 'IFE' }, { name: 'FA' }] },
                  },
                },
                {
                  $type: 'SingleOwnedIssueCustomField',
                  name: 'Team',
                  projectCustomField: {
                    canBeEmpty: false,
                    field: { name: 'Team', fieldType: { id: 'ownedField[1]', valueType: 'ownedField' } },
                    bundle: { values: [{ name: 'QA' }, { name: 'Mobile' }] },
                  },
                },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/api/issues?fields=') && init?.method === 'POST') {
        capturedCreateBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            idReadable: 'QA-77',
            summary: String(capturedCreateBody.summary ?? ''),
            customFields: [{ name: 'State', value: { name: 'Backlog' } }],
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    };

    const adapter = new YouTrackAdapter(mockFetch);
    const cfg = {
      baseUrl: 'https://yt.example.com',
      authType: 'bearer' as const,
      credentials: 'perm:test',
      defaultProjectKey: 'QA',
    };

    const fields = await adapter.getRequiredFields(cfg);
    expect(fields.map((f) => [f.name, f.type, f.rawType, f.required])).toEqual([
      ['State', 'state', 'StateIssueCustomField', true],
      ['System', 'multi_enum', 'MultiEnumIssueCustomField', true],
      ['Team', 'owned', 'SingleOwnedIssueCustomField', true],
    ]);

    const created = await adapter.createIssue(cfg, {
      title: 'Test bug',
      description: 'Repro steps',
      issueType: 'Bug',
      customFields: [
        { name: 'State', value: 'Backlog', type: 'state' },
        { name: 'System', value: 'IFE, FA', type: 'enum' }, // even if caller omits rawType, adapter resolves MultiEnumIssueCustomField
        { name: 'Team', value: 'QA', type: 'owned', rawType: 'SingleOwnedIssueCustomField' },
      ],
    });

    expect(created.key).toBe('QA-77');
    expect((capturedCreateBody as { customFields: unknown[] } | null)?.customFields).toEqual([
      { $type: 'StateIssueCustomField', name: 'State', value: { name: 'Backlog' } },
      {
        $type: 'MultiEnumIssueCustomField',
        name: 'System',
        value: [{ name: 'IFE' }, { name: 'FA' }],
      },
      { $type: 'SingleOwnedIssueCustomField', name: 'Team', value: { name: 'QA' } },
    ]);
  });
});
