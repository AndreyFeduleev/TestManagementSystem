import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

function extractCookie(setCookie: string | string[] | undefined): string {
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  return (raw ?? '').split(';')[0] ?? '';
}

describe('Stage 18: QA Fixes (YouTrack Custom Fields, Audit RBAC, Validation, Pending Viewers, Manual Run Picker)', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('returns 400 fieldErrors on invalid email during setup, enforces /audit RBAC, exposes pending viewers, and creates manual cross-suite runs', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'multi-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // 1. Setup validation error (400 with fieldErrors.email)
    const badSetupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 's@s',
        password: 'Password123!',
        displayName: 'A',
      },
    });
    expect(badSetupRes.statusCode).toBe(400);
    const badBody = badSetupRes.json();
    expect(badBody.error).toBe('Validation error');
    expect(badBody.details?.fieldErrors?.email?.length).toBeGreaterThan(0);

    // 2. Valid setup admin
    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/setup',
      payload: {
        email: 'admin@qa.local',
        password: 'Password123!',
        displayName: 'Admin QA',
      },
    });
    expect(setupRes.statusCode).toBe(201);
    const adminCookie = extractCookie(setupRes.headers['set-cookie']);

    // 3. Create lead, tester, active viewer, and pending (invited) viewer
    const createActiveUser = async (email: string, role: 'lead' | 'tester' | 'viewer') => {
      const uRes = await app.inject({
        method: 'POST',
        url: '/api/v1/users',
        headers: { cookie: adminCookie },
        payload: { email, password: 'Password123!', displayName: role.toUpperCase(), role },
      });
      expect(uRes.statusCode).toBe(201);
      const id = uRes.json().user.id as string;
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email, password: 'Password123!' },
      });
      expect(loginRes.statusCode).toBe(200);
      return { id, cookie: extractCookie(loginRes.headers['set-cookie']) };
    };

    const lead = await createActiveUser('lead@qa.local', 'lead');
    const tester = await createActiveUser('tester@qa.local', 'tester');
    const viewer = await createActiveUser('viewer@qa.local', 'viewer');

    const invitePendingViewerRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users/invite',
      headers: { cookie: adminCookie },
      payload: {
        email: 'pending.viewer@qa.local',
        displayName: 'Pending Viewer',
        role: 'viewer',
      },
    });
    expect(invitePendingViewerRes.statusCode).toBe(201);
    const pendingViewerId = invitePendingViewerRes.json().user.id as string;

    // 4. Audit log RBAC: 200 for admin, 403 for lead / tester / viewer
    const adminAudit = await app.inject({
      method: 'GET',
      url: '/api/v1/audit',
      headers: { cookie: adminCookie },
    });
    expect(adminAudit.statusCode).toBe(200);
    expect(Array.isArray(adminAudit.json().events)).toBe(true);

    for (const u of [lead, tester, viewer]) {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/audit',
        headers: { cookie: u.cookie },
      });
      expect(res.statusCode).toBe(403);
    }

    // 5. Project members endpoint returns both active and pending viewers
    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { cookie: adminCookie },
      payload: { key: 'QA_PRJ', name: 'QA Project' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = projRes.json().project.id as string;

    const membersRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/members`,
      headers: { cookie: adminCookie },
    });
    expect(membersRes.statusCode).toBe(200);
    const viewersList = membersRes.json().viewers as {
      id: string;
      email: string;
      isActive: boolean;
    }[];
    expect(viewersList.some((v) => v.id === viewer.id && v.isActive === true)).toBe(true);
    expect(
      viewersList.some((v) => v.id === pendingViewerId && v.isActive === false),
    ).toBe(true);

    // 6. Manual cross-suite itemIds run creation
    const suiteARes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      headers: { cookie: adminCookie },
      payload: { title: 'Header' },
    });
    const suiteAId = suiteARes.json().suite.id as string;

    const suiteBRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      headers: { cookie: adminCookie },
      payload: { title: 'Catalog' },
    });
    const suiteBId = suiteBRes.json().suite.id as string;

    const itemARes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { title: 'Nav semantics', kind: 'case', suiteId: suiteAId },
    });
    const itemAId = itemARes.json().item.id as string;

    const itemBRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { title: 'Image alt text', kind: 'checklist', suiteId: suiteBId },
    });
    const itemBId = itemBRes.json().item.id as string;

    // Extra item in Suite A that should NOT be included
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      headers: { cookie: adminCookie },
      payload: { title: 'Logo link', kind: 'case', suiteId: suiteAId },
    });

    const manualRunRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      headers: { cookie: adminCookie },
      payload: {
        title: 'Cross-suite Manual Run',
        itemIds: [itemAId, itemBId],
      },
    });
    expect(manualRunRes.statusCode).toBe(201);
    const runId = manualRunRes.json().run.id as string;

    const runDetailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/runs/${runId}`,
      headers: { cookie: adminCookie },
    });
    expect(runDetailRes.statusCode).toBe(200);
    const runItems = runDetailRes.json().items as { testItemId: string }[];
    expect(runItems).toHaveLength(2);
    expect(runItems.map((ri) => ri.testItemId).sort()).toEqual([itemAId, itemBId].sort());
  });

  it('fetches YouTrack required custom fields, surfaces 400 missingField, and creates issue with customFields', async () => {
    let lastCreatedPayload: {
      summary?: string;
      customFields?: { $type?: string; name?: string; value?: unknown }[];
    } | null = null;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/api/admin/projects/YT')) {
        return new Response(
          JSON.stringify({ id: '0-7', shortName: 'YT' }),
          { status: 200 },
        );
      }
      if (url.includes('/api/admin/projects/0-7/customFields')) {
        return new Response(
          JSON.stringify([
            {
              canBeEmpty: false,
              field: { name: 'System', fieldType: { id: 'ownedField[1]', valueType: 'ownedField' } },
              bundle: { values: [{ name: 'Frontend' }, { name: 'Backend' }] },
            },
            {
              canBeEmpty: true,
              field: { name: 'Priority', fieldType: { id: 'enum[1]', valueType: 'enum' } },
              bundle: { values: [{ name: 'Normal' }, { name: 'Critical' }] },
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/api/issues?') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as {
          summary?: string;
          customFields?: { $type?: string; name?: string; value?: unknown }[];
        };
        lastCreatedPayload = body;
        const hasSystem = body.customFields?.some((cf) => cf.name === 'System');
        if (!hasSystem) {
          return new Response(
            JSON.stringify({
              error: 'Field required',
              error_description: 'System is required',
              error_field: 'System',
            }),
            { status: 400 },
          );
        }
        return new Response(
          JSON.stringify({
            idReadable: 'YT-42',
            summary: body.summary,
            customFields: [{ name: 'State', value: { name: 'Open' } }],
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

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'YTWEB', name: 'YT Web' },
    });
    const projectId = projRes.json().project.id as string;

    const integRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      payload: {
        provider: 'youtrack',
        name: 'Company YouTrack',
        baseUrl: 'https://yt.company.local',
        credentials: 'perm:yt-secret',
        defaultProjectKey: 'YT',
      },
    });
    expect(integRes.statusCode).toBe(201);
    const integrationId = integRes.json().integration.id as string;

    // 1. Fetch required fields metadata
    const fieldsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/integrations/${integrationId}/fields`,
    });
    expect(fieldsRes.statusCode).toBe(200);
    expect(fieldsRes.json().fields).toEqual([
      {
        name: 'System',
        required: true,
        type: 'owned',
        rawType: 'SingleOwnedIssueCustomField',
        options: ['Frontend', 'Backend'],
      },
      {
        name: 'Priority',
        required: false,
        type: 'enum',
        rawType: 'SingleEnumIssueCustomField',
        options: ['Normal', 'Critical'],
      },
    ]);

    // 2. Create item & run
    const itemRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { title: 'Checkout 500 error', kind: 'case' },
    });
    const itemId = itemRes.json().item.id as string;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs`,
      payload: { title: 'Smoke', itemIds: [itemId] },
    });
    const runId = runRes.json().run.id as string;
    const runDetail = await app.inject({ method: 'GET', url: `/api/v1/runs/${runId}` });
    const runItemId = runDetail.json().items[0].id as string;

    // 3. Creating bug without System triggers 400 with details.missingField = 'System'
    const failBugRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      payload: {
        integrationId,
        title: '[YTWEB-1] Checkout 500 error',
        description: 'Steps...',
      },
    });
    expect(failBugRes.statusCode).toBe(400);
    expect(failBugRes.json().details?.missingField).toBe('System');

    // 4. Retrying with customFields succeeds and sends SingleOwnedIssueCustomField
    const okBugRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      payload: {
        integrationId,
        title: '[YTWEB-1] Checkout 500 error',
        description: 'Steps...',
        customFields: [{ name: 'System', value: 'Frontend', type: 'owned' }],
      },
    });
    expect(okBugRes.statusCode).toBe(201);
    expect(okBugRes.json().issueLink.externalKey).toBe('YT-42');
    expect(lastCreatedPayload?.customFields).toEqual([
      {
        $type: 'SingleOwnedIssueCustomField',
        name: 'System',
        value: { name: 'Frontend' },
      },
    ]);
  });
});
