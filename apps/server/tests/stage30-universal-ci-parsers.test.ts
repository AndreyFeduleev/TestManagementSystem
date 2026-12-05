import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { parseAllureResults, parseJunitXmlReport } from '../src/services/automationParsers.js';

describe('Stage 30: Universal CI Ingest (JUnit XML & Allure JSON)', () => {
  const handles: DbHandle[] = [];
  const apps: FastifyInstance[] = [];

  afterEach(async () => {
    while (apps.length > 0) {
      const a = apps.pop();
      if (a) await a.close();
    }
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  async function setupSingleUser() {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    apps.push(app);

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'UNI', name: 'Universal CI' },
    });
    const projectId = (pRes.json() as { project: { id: string } }).project.id;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { kind: 'case', title: 'Login flow' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/items`,
      payload: { kind: 'case', title: 'Payment flow' },
    });

    return { app, projectId };
  }

  it('parses JUnit XML directly via Content-Type: application/xml and matches case codes', async () => {
    const { app, projectId } = await setupSingleUser();

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites>
  <testsuite name="pytest" tests="3" failures="1" skipped="1">
    <testcase classname="tests.auth" name="[UNI-1] Login succeeds" time="0.55" />
    <testcase classname="tests.pay" name="[UNI-2] Payment fails" time="1.20">
      <failure message="AssertionError: expected 200 &amp; got 500">Traceback line 1&#10;line 2</failure>
    </testcase>
    <testcase classname="tests.skip" name="Skipped test" time="0.01">
      <skipped message="WIP" />
    </testcase>
  </testsuite>
</testsuites>`;

    const parsed = parseJunitXmlReport(xml);
    expect(parsed.results).toHaveLength(3);
    expect(parsed.results[1]?.errorMessage).toBe('AssertionError: expected 200 & got 500');

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest?ciProvider=github&title=Pytest+CI&branch=main&autoMarkAutomated=1`,
      headers: { 'content-type': 'application/xml' },
      payload: xml,
    });

    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      run: {
        title: string;
        totalCount: number;
        passedCount: number;
        failedCount: number;
        skippedCount: number;
        matchedCount: number;
        status: string;
      };
      matchedCodes: string[];
    };
    expect(body.run.title).toBe('Pytest CI');
    expect(body.run.totalCount).toBe(3);
    expect(body.run.passedCount).toBe(1);
    expect(body.run.failedCount).toBe(1);
    expect(body.run.skippedCount).toBe(1);
    expect(body.run.matchedCount).toBe(2);
    expect(body.run.status).toBe('failed');
    expect(body.matchedCodes).toEqual(expect.arrayContaining(['UNI-1', 'UNI-2']));
  });

  it('ingests Allure JSON results array and maps tms labels, broken->failed, and duration', async () => {
    const { app, projectId } = await setupSingleUser();

    const allureResults = [
      {
        name: 'User logs in',
        fullName: 'auth.spec.ts#User logs in',
        status: 'passed',
        start: 1700000000000,
        stop: 1700000000450,
        labels: [{ name: 'tms', value: 'UNI-1' }],
      },
      {
        name: '[UNI-2] Payment gateway timeout',
        status: 'broken',
        start: 1700000001000,
        stop: 1700000002200,
        statusDetails: { message: 'Gateway 504', trace: 'Error: 504\n at pay.ts:10' },
      },
    ];

    const parsed = parseAllureResults(allureResults);
    expect(parsed.results).toHaveLength(2);
    expect(parsed.results[0]?.durationMs).toBe(450);
    expect(parsed.results[1]?.status).toBe('failed');

    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/automation/ingest`,
      payload: {
        ciProvider: 'gitlab',
        title: 'Allure Suite',
        allureResults,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as {
      run: { totalCount: number; passedCount: number; failedCount: number; matchedCount: number };
    };
    expect(body.run.totalCount).toBe(2);
    expect(body.run.passedCount).toBe(1);
    expect(body.run.failedCount).toBe(1);
    expect(body.run.matchedCount).toBe(2);
  });
});
