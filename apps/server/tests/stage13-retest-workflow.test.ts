import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 13: Informative Validation Errors & Two-Way YouTrack/Jira Retest Workflow', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('returns explicit fieldErrors when project key contains spaces or invalid characters', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'SHIEKH WEB', name: 'Shiekhshoes web' },
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error).toBe('Validation error');
    expect(body.details.fieldErrors.key[0]).toContain('no spaces');

    await app.close();
  });

  it('supports YouTrack fallback project lookup on createIssue and full two-way retest workflow', async () => {
    let commandPayload: Record<string, unknown> | null = null;
    let currentState = 'Fixed';

    const trackerFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      // Simulate restricted token: /api/admin/projects returns 403
      if (url.includes('/api/admin/projects')) {
        return new Response('Forbidden', { status: 403 });
      }
      // Fallback project resolution via /api/issues?query=project...
      if (url.includes('/api/issues') && url.includes('project(id,shortName)')) {
        return new Response(
          JSON.stringify([{ idReadable: 'APP-1', project: { id: '0-1', shortName: 'APP' } }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // createIssue POST /api/issues
      if (url.includes('/api/issues') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            idReadable: 'APP-99',
            summary: 'New bug',
            customFields: [{ name: 'State', value: { name: 'Open' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // getIssue GET /api/issues/APP-10
      if (url.includes('/api/issues/APP-10')) {
        return new Response(
          JSON.stringify({
            idReadable: 'APP-10',
            summary: 'Checkout button broken',
            description: '500 on submit',
            customFields: [{ name: 'State', value: { name: currentState } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // searchIssues GET /api/issues?query=...
      if (url.includes('/api/issues?') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify([
            {
              idReadable: 'APP-10',
              summary: 'Checkout button broken',
              description: '500 on submit',
              customFields: [{ name: 'State', value: { name: 'Fixed' } }],
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      // updateIssueStatus POST /api/commands
      if (url.endsWith('/api/commands') && init?.method === 'POST') {
        commandPayload = JSON.parse(String(init.body)) as Record<string, unknown>;
        currentState = 'Verified';
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not Found', { status: 404 });
    };

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, trackerFetch });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'WEB', name: 'Web App' },
    });
    const projectId = projRes.json().project.id;

    const intRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      payload: {
        provider: 'youtrack',
        name: 'Corp YouTrack',
        baseUrl: 'https://yt.example.local/issues',
        authType: 'bearer',
        credentials: 'perm:yt-secret',
        defaultProjectKey: 'APP',
      },
    });
    expect(intRes.statusCode).toBe(201);
    const integrationId = intRes.json().integration.id;

    // 1. Search issues in YouTrack
    const searchRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations/search-issues`,
      payload: { integrationId, query: 'project: {APP} State: Fixed' },
    });
    expect(searchRes.statusCode).toBe(200);
    expect(searchRes.json().issues).toHaveLength(1);
    expect(searchRes.json().issues[0]).toMatchObject({
      key: 'APP-10',
      status: 'Fixed',
    });

    // 2. Create Retest Run from selected YouTrack issue
    const retestRunRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs/from-tracker`,
      payload: {
        title: 'Retest Fixed Bugs',
        environment: 'Stage',
        integrationId,
        issueKeys: ['APP-10'],
      },
    });
    expect(retestRunRes.statusCode).toBe(201);
    const retestBody = retestRunRes.json();
    expect(retestBody.items).toHaveLength(1);
    expect(retestBody.items[0].snapshot.code).toBe('APP-10');
    const linkId = retestBody.items[0].issueLinks[0].id;
    const runItemId = retestBody.items[0].id;

    // 3. Verify fallback createIssue works even when /api/admin/projects returns 403
    const createBugRes = await app.inject({
      method: 'POST',
      url: `/api/v1/run-items/${runItemId}/issues/create`,
      payload: { integrationId, title: 'New bug', description: 'Details' },
    });
    expect(createBugRes.statusCode).toBe(201);
    expect(createBugRes.json().issueLink.externalKey).toBe('APP-99');

    // 4. Push status Verified + comment back to YouTrack
    const pushRes = await app.inject({
      method: 'POST',
      url: `/api/v1/issues/${linkId}/status`,
      payload: { status: 'Verified', comment: 'Verified on Stage build #42' },
    });
    expect(pushRes.statusCode).toBe(200);
    expect(commandPayload).toEqual({
      query: 'State Verified',
      issues: [{ idReadable: 'APP-10' }],
      comment: 'Verified on Stage build #42',
    });
    expect(pushRes.json().issueLink.cachedStatus).toBe('Verified');

    await app.close();
  });

  it('supports Jira JQL search, transition-based status push, and clear error on invalid transition', async () => {
    let transitionedToId: string | null = null;
    let postedComment: string | null = null;
    let jiraStatus = 'In Review';

    const trackerFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/rest/api/2/search')) {
        return new Response(
          JSON.stringify({
            issues: [
              {
                key: 'JIRA-7',
                fields: { summary: 'Fix modal overlap', status: { name: 'In Review' } },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/rest/api/2/issue/JIRA-7/transitions') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            transitions: [
              { id: '21', name: 'Approve', to: { name: 'Done' } },
              { id: '31', name: 'Reopen', to: { name: 'Reopened' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/rest/api/2/issue/JIRA-7/transitions') && init?.method === 'POST') {
        transitionedToId = JSON.parse(String(init.body)).transition.id;
        jiraStatus = 'Done';
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/rest/api/2/issue/JIRA-7/comment') && init?.method === 'POST') {
        postedComment = JSON.parse(String(init.body)).body;
        return new Response('{}', { status: 201 });
      }
      if (url.includes('/rest/api/2/issue/JIRA-7')) {
        return new Response(
          JSON.stringify({
            key: 'JIRA-7',
            fields: { summary: 'Fix modal overlap', status: { name: jiraStatus } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle, trackerFetch });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'JPR', name: 'Jira Project' },
    });
    const projectId = projRes.json().project.id;

    const intRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/integrations`,
      payload: {
        provider: 'jira',
        name: 'Corp Jira',
        baseUrl: 'https://jira.example.local',
        authType: 'basic',
        credentials: 'qa@example.com:token',
        defaultProjectKey: 'JIRA',
      },
    });
    const integrationId = intRes.json().integration.id;

    const runRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/runs/from-tracker`,
      payload: {
        title: 'Jira Retest',
        integrationId,
        issueKeys: ['JIRA-7'],
      },
    });
    expect(runRes.statusCode).toBe(201);
    const linkId = runRes.json().items[0].issueLinks[0].id;

    // Unknown transition returns 400 listing available transitions
    const badPush = await app.inject({
      method: 'POST',
      url: `/api/v1/issues/${linkId}/status`,
      payload: { status: 'NonExistent' },
    });
    expect(badPush.statusCode).toBe(400);
    expect(badPush.json().error).toContain('Done, Reopened');

    // Valid transition + comment succeeds
    const okPush = await app.inject({
      method: 'POST',
      url: `/api/v1/issues/${linkId}/status`,
      payload: { status: 'Done', comment: 'Re-tested and verified' },
    });
    expect(okPush.statusCode).toBe(200);
    expect(transitionedToId).toBe('21');
    expect(postedComment).toBe('Re-tested and verified');
    expect(okPush.json().issueLink.cachedStatus).toBe('Done');

    await app.close();
  });
});
