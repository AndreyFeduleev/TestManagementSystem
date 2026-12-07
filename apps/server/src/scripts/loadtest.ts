import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';

type Category = 'read' | 'write' | 'ci_ingest' | 'upload' | 'report';

interface Sample {
  category: Category;
  status: number;
  ms: number;
  ok: boolean;
  errorMsg?: string;
}

class StatsCollector {
  readonly samples: Sample[] = [];
  isolationChecks = 0;
  isolationPassed = 0;

  record(sample: Sample) {
    this.samples.push(sample);
  }

  recordIsolation(passed: boolean) {
    this.isolationChecks++;
    if (passed) this.isolationPassed++;
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function summarize(name: string, collector: StatsCollector, elapsedMs: number) {
  const total = collector.samples.length;
  const err5xx = collector.samples.filter((s) => s.status >= 500 || s.status === 0).length;
  const errOther = collector.samples.filter((s) => !s.ok && s.status > 0 && s.status < 500).length;
  const latencies = collector.samples.map((s) => s.ms).sort((a, b) => a - b);
  const rps = total / Math.max(elapsedMs / 1000, 0.001);

  console.log(`\n=== ${name} (${(elapsedMs / 1000).toFixed(1)}s) ===`);
  console.log(
    `Total: ${total} reqs | RPS: ${rps.toFixed(1)} | 5xx/net: ${err5xx} | 4xx(unexp): ${errOther}`,
  );
  console.log(
    `Latency: p50=${percentile(latencies, 50).toFixed(1)}ms  p95=${percentile(latencies, 95).toFixed(1)}ms  p99=${percentile(latencies, 99).toFixed(1)}ms  max=${(latencies[latencies.length - 1] ?? 0).toFixed(1)}ms`,
  );
  if (collector.isolationChecks > 0) {
    console.log(
      `Viewer isolation (403 on other dept project): ${collector.isolationPassed}/${collector.isolationChecks}`,
    );
  }

  const categories: Category[] = ['read', 'write', 'ci_ingest', 'upload', 'report'];
  for (const cat of categories) {
    const sub = collector.samples.filter((s) => s.category === cat);
    if (sub.length === 0) continue;
    const subLat = sub.map((s) => s.ms).sort((a, b) => a - b);
    const subErr = sub.filter((s) => !s.ok).length;
    console.log(
      `  - ${cat.padEnd(10)} n=${String(sub.length).padStart(4)}  p50=${percentile(subLat, 50).toFixed(1)}ms  p95=${percentile(subLat, 95).toFixed(1)}ms  err=${subErr}`,
    );
  }

  if (err5xx > 0 || errOther > 0) {
    const firstErrs = collector.samples.filter((s) => !s.ok).slice(0, 5);
    for (const fe of firstErrs) {
      console.log(`  [err sample] cat=${fe.category} status=${fe.status} msg=${fe.errorMsg ?? ''}`);
    }
  }

  return { total, err5xx, errOther, rps };
}

async function httpReq(
  baseUrl: string,
  method: string,
  urlPath: string,
  options: {
    cookie?: string;
    bearer?: string;
    json?: unknown;
    xml?: string;
    expectedStatuses?: number[];
  } = {},
): Promise<{ status: number; ms: number; ok: boolean; body: unknown; headers: Headers; errorMsg?: string }> {
  const t0 = performance.now();
  const headers: Record<string, string> = {};
  if (options.cookie) headers['cookie'] = options.cookie;
  if (options.bearer) headers['authorization'] = `Bearer ${options.bearer}`;
  let bodyStr: string | undefined;
  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    bodyStr = JSON.stringify(options.json);
  } else if (options.xml !== undefined) {
    headers['content-type'] = 'application/xml';
    bodyStr = options.xml;
  }

  try {
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: bodyStr,
    });
    const ms = performance.now() - t0;
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // plain text / html
    }
    const allowed = options.expectedStatuses ?? [200, 201, 204];
    const ok = allowed.includes(res.status);
    return {
      status: res.status,
      ms,
      ok,
      body: parsed,
      headers: res.headers,
      errorMsg: ok ? undefined : text.slice(0, 200),
    };
  } catch (err) {
    return {
      status: 0,
      ms: performance.now() - t0,
      ok: false,
      body: null,
      headers: new Headers(),
      errorMsg: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractSessionCookie(headers: Headers): string {
  const setCookie = headers.get('set-cookie') ?? '';
  const match = setCookie.match(/testfed_session=[^;]+/);
  if (!match) {
    throw new Error(`Missing testfed_session cookie in response: ${setCookie}`);
  }
  return match[0];
}

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-loadtest-'));
  const dbUrl = process.env.DATABASE_URL?.trim() || `sqlite:${path.join(tmpDir, 'loadtest.db')}`;

  const config = loadConfig({
    PORT: '3999',
    HOST: '127.0.0.1',
    AUTH_MODE: 'multi-user',
    DATA_DIR: tmpDir,
    DATABASE_URL: dbUrl,
    ADMIN_EMAIL: 'admin@loadtest.local',
    ADMIN_PASSWORD: 'LoadtestPass123!',
    ADMIN_NAME: 'Loadtest Admin',
    RATE_LIMIT_MAX: '0',
    LOGIN_MAX_ATTEMPTS: '0',
    COOKIE_SECURE: 'false',
  });

  const dbHandle = createDatabase(config);
  await runMigrations(dbHandle.db);
  const app = await buildApp({ config, dbHandle });
  const address = await app.listen({ port: 0, host: '127.0.0.1' });

  console.log(`Testfed Loadtest running on ${address} (dialect=${dbHandle.dialect})`);

  try {
    // 1. Login admin
    const loginAdmin = await httpReq(address, 'POST', '/api/v1/auth/login', {
      json: { email: 'admin@loadtest.local', password: 'LoadtestPass123!' },
    });
    if (!loginAdmin.ok) throw new Error(`Admin login failed: ${loginAdmin.status}`);
    const adminCookie = extractSessionCookie(loginAdmin.headers);

    // 2. Create 2 projects (LOAD + OTHER)
    const p1Res = await httpReq(address, 'POST', '/api/v1/projects', {
      cookie: adminCookie,
      json: { key: 'LOAD', name: 'Main QA Project' },
    });
    const p2Res = await httpReq(address, 'POST', '/api/v1/projects', {
      cookie: adminCookie,
      json: { key: 'OTHER', name: 'Other Department Project' },
    });
    const projectId = (p1Res.body as { project: { id: string } }).project.id;
    const otherProjectId = (p2Res.body as { project: { id: string } }).project.id;

    // 3. Seed 1,000 items via CSV import (2 chunks of 500)
    const csvHeader = 'kind,suite_path,title,priority,step_action,step_expected\n';
    for (let chunk = 0; chunk < 2; chunk++) {
      const lines: string[] = [];
      for (let i = 0; i < 500; i++) {
        const idx = chunk * 500 + i + 1;
        const kind = idx % 4 === 0 ? 'checklist' : 'case';
        const suite = `Suite ${(idx % 10) + 1}`;
        lines.push(`${kind},${suite},Test Item ${idx},medium,Step 1 for ${idx},Expected ${idx}`);
      }
      const imp = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/import/csv`, {
        cookie: adminCookie,
        json: { mode: 'create', csvText: csvHeader + lines.join('\n') },
      });
      if (!imp.ok) throw new Error(`Seed CSV import failed: ${imp.status} ${imp.errorMsg}`);
    }

    // Fetch first 150 items for shared run
    const itemsListRes = await httpReq(
      address,
      'GET',
      `/api/v1/projects/${projectId}/items?limit=150`,
      { cookie: adminCookie },
    );
    const itemsList = (itemsListRes.body as { items: Array<{ id: string; code: string }> }).items;
    const runRes = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/runs`, {
      cookie: adminCookie,
      json: {
        title: 'Loadtest Regression Run',
        environment: 'staging',
        itemIds: itemsList.slice(0, 150).map((i) => i.id),
      },
    });
    const runId = (runRes.body as { run: { id: string } }).run.id;
    const runDetail = await httpReq(address, 'GET', `/api/v1/runs/${runId}`, { cookie: adminCookie });
    const runItems = (
      runDetail.body as {
        items: Array<{ id: string; testItemId: string; snapshot: { kind: string; checklistItems: Array<{ id: string }> } }>;
      }
    ).items;

    // Create Project API Token for CI ingest
    const tokRes = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/api-tokens`, {
      cookie: adminCookie,
      json: { name: 'Loadtest GitLab/Jenkins Token' },
    });
    const ciToken = (tokRes.body as { plainTextToken: string }).plainTextToken;

    // 4. Create 3 testers + 1 viewer, assign viewer ONLY to LOAD project
    const testerCookies: string[] = [];
    for (let t = 1; t <= 3; t++) {
      const email = `tester${t}@loadtest.local`;
      await httpReq(address, 'POST', '/api/v1/users', {
        cookie: adminCookie,
        json: { email, displayName: `Tester ${t}`, password: 'TesterPass123!', role: 'tester' },
      });
      const lr = await httpReq(address, 'POST', '/api/v1/auth/login', {
        json: { email, password: 'TesterPass123!' },
      });
      testerCookies.push(extractSessionCookie(lr.headers));
    }

    const vCreate = await httpReq(address, 'POST', '/api/v1/users', {
      cookie: adminCookie,
      json: {
        email: 'viewer@loadtest.local',
        displayName: 'QA Manager Viewer',
        password: 'ViewerPass123!',
        role: 'viewer',
      },
    });
    const viewerId = (vCreate.body as { user: { id: string } }).user.id;
    await httpReq(address, 'PUT', `/api/v1/projects/${projectId}/members`, {
      cookie: adminCookie,
      json: { userIds: [viewerId] },
    });
    const vLogin = await httpReq(address, 'POST', '/api/v1/auth/login', {
      json: { email: 'viewer@loadtest.local', password: 'ViewerPass123!' },
    });
    const viewerCookie = extractSessionCookie(vLogin.headers);

    // 1x1 PNG + padding (~50 KB)
    const pngBase =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const paddedPng = Buffer.concat([
      Buffer.from(pngBase, 'base64'),
      Buffer.alloc(50 * 1024, 0),
    ]).toString('base64');

    const junitSample = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="gitlab-e2e" tests="3" failures="1">
  <testcase classname="auth" name="[LOAD-1] Login OK" time="0.32" />
  <testcase classname="cart" name="[LOAD-2] Checkout OK" time="0.55" />
  <testcase classname="pay" name="[LOAD-3] Card 3DS" time="1.10"><failure message="Timeout">Timeout</failure></testcase>
</testsuite>`;

    // =========================================================================
    // Phase 1: Single user (admin), 10 seconds
    // =========================================================================
    const phase1Stats = new StatsCollector();
    const p1Start = performance.now();
    const p1End = p1Start + 10_000;
    let p1Iter = 0;

    while (performance.now() < p1End) {
      const step = p1Iter % 6;
      const ri = runItems[p1Iter % runItems.length]!;
      if (step === 0) {
        const r = await httpReq(address, 'GET', `/api/v1/projects/${projectId}/items?limit=50`, {
          cookie: adminCookie,
        });
        phase1Stats.record({ category: 'read', ...r });
      } else if (step === 1) {
        const r = await httpReq(address, 'GET', '/api/v1/search?q=LOAD', { cookie: adminCookie });
        phase1Stats.record({ category: 'read', ...r });
      } else if (step === 2) {
        const r = await httpReq(address, 'PATCH', `/api/v1/run-items/${ri.id}`, {
          cookie: adminCookie,
          json: { status: p1Iter % 2 === 0 ? 'passed' : 'failed', actualResult: 'Loadtest note' },
        });
        phase1Stats.record({ category: 'write', ...r });
      } else if (step === 3) {
        const r = await httpReq(address, 'GET', `/api/v1/projects/${projectId}/dashboard`, {
          cookie: adminCookie,
        });
        phase1Stats.record({ category: 'read', ...r });
      } else if (step === 4) {
        const r = await httpReq(address, 'GET', `/api/v1/runs/${runId}/report/html`, {
          cookie: adminCookie,
        });
        phase1Stats.record({ category: 'report', ...r });
      } else {
        const r = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/items`, {
          cookie: adminCookie,
          json: { kind: 'case', title: `Solo Item ${p1Iter}`, priority: 'low' },
        });
        phase1Stats.record({ category: 'write', ...r });
      }
      p1Iter++;
    }
    const p1Summary = summarize('Phase 1: Single User (1 Admin)', phase1Stats, performance.now() - p1Start);

    // =========================================================================
    // Phase 2: 5-Person Team (1 Admin + 3 Testers + 1 Viewer), 15 seconds
    // =========================================================================
    const phase2Stats = new StatsCollector();
    const p2Start = performance.now();
    const p2End = p2Start + 15_000;

    const adminWorker = async () => {
      let n = 0;
      while (performance.now() < p2End) {
        if (n % 4 === 0) {
          const r = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/automation/ingest`, {
            bearer: ciToken,
            xml: junitSample,
          });
          phase2Stats.record({ category: 'ci_ingest', ...r });
        } else if (n % 4 === 1) {
          const r = await httpReq(address, 'GET', `/api/v1/projects/${projectId}/dashboard`, {
            cookie: adminCookie,
          });
          phase2Stats.record({ category: 'read', ...r });
        } else if (n % 4 === 2) {
          const r = await httpReq(address, 'POST', `/api/v1/projects/${projectId}/items`, {
            cookie: adminCookie,
            json: { kind: 'case', title: `Team Admin Case ${n}`, priority: 'medium' },
          });
          phase2Stats.record({ category: 'write', ...r });
        } else {
          const r = await httpReq(address, 'GET', `/api/v1/projects/${projectId}/export/csv`, {
            cookie: adminCookie,
          });
          phase2Stats.record({ category: 'report', ...r });
        }
        n++;
        await new Promise((res) => setTimeout(res, 60));
      }
    };

    const testerWorker = async (workerIdx: number, cookie: string) => {
      let n = 0;
      const sliceStart = workerIdx * 40;
      while (performance.now() < p2End) {
        const ri = runItems[sliceStart + (n % 40)]!;
        const mod = n % 5;
        if (mod === 0) {
          const r = await httpReq(address, 'GET', `/api/v1/runs/${runId}`, { cookie });
          phase2Stats.record({ category: 'read', ...r });
        } else if (mod === 1 || mod === 2) {
          const r = await httpReq(address, 'PATCH', `/api/v1/run-items/${ri.id}`, {
            cookie,
            json: {
              status: n % 3 === 0 ? 'failed' : 'passed',
              actualResult: `Tester ${workerIdx + 1} step ${n}`,
            },
          });
          phase2Stats.record({ category: 'write', ...r });
        } else if (mod === 3) {
          const r = await httpReq(address, 'POST', `/api/v1/items/${ri.testItemId}/comments`, {
            cookie,
            json: { body: `Comment from tester ${workerIdx + 1} #${n}` },
          });
          phase2Stats.record({ category: 'write', ...r });
        } else {
          if (n % 10 === 4) {
            const r = await httpReq(address, 'POST', `/api/v1/items/${ri.testItemId}/attachments`, {
              cookie,
              json: {
                fileName: `shot-${workerIdx}-${n}.png`,
                mimeType: 'image/png',
                dataBase64: paddedPng,
              },
            });
            phase2Stats.record({ category: 'upload', ...r });
          } else {
            const r = await httpReq(address, 'GET', '/api/v1/search?q=Test', { cookie });
            phase2Stats.record({ category: 'read', ...r });
          }
        }
        n++;
        await new Promise((res) => setTimeout(res, 25));
      }
    };

    const viewerWorker = async () => {
      let n = 0;
      while (performance.now() < p2End) {
        const mod = n % 4;
        if (mod === 0) {
          const r = await httpReq(address, 'GET', `/api/v1/projects/${projectId}/dashboard`, {
            cookie: viewerCookie,
          });
          phase2Stats.record({ category: 'read', ...r });
        } else if (mod === 1) {
          const r = await httpReq(address, 'GET', `/api/v1/runs/${runId}`, {
            cookie: viewerCookie,
          });
          phase2Stats.record({ category: 'read', ...r });
        } else if (mod === 2) {
          const r = await httpReq(address, 'GET', `/api/v1/runs/${runId}/report/html`, {
            cookie: viewerCookie,
          });
          phase2Stats.record({ category: 'report', ...r });
        } else {
          const r = await httpReq(address, 'GET', `/api/v1/projects/${otherProjectId}/items`, {
            cookie: viewerCookie,
            expectedStatuses: [403],
          });
          phase2Stats.recordIsolation(r.status === 403);
          phase2Stats.record({ category: 'read', ...r });
        }
        n++;
        await new Promise((res) => setTimeout(res, 40));
      }
    };

    await Promise.all([
      adminWorker(),
      testerWorker(0, testerCookies[0]!),
      testerWorker(1, testerCookies[1]!),
      testerWorker(2, testerCookies[2]!),
      viewerWorker(),
    ]);

    const p2Summary = summarize(
      'Phase 2: 5-Person Team (1 Admin + 3 Testers + 1 Viewer)',
      phase2Stats,
      performance.now() - p2Start,
    );

    const rssMb = (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    console.log(`\nPeak/Final Process RSS: ${rssMb} MB`);

    const failed =
      p1Summary.err5xx > 0 ||
      p1Summary.errOther > 0 ||
      p2Summary.err5xx > 0 ||
      p2Summary.errOther > 0 ||
      phase2Stats.isolationPassed !== phase2Stats.isolationChecks;
    if (failed) {
      process.exitCode = 1;
    }
  } finally {
    await app.close();
    await dbHandle.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

void main();
