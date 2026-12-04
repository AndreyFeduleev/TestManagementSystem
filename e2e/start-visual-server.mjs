import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const PORT = 3495;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DATA_DIR = '/tmp/testfed-visual-e2e';
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const SEED_PATH = path.join(DATA_DIR, 'seed.json');

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function api(urlPath, opts = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${urlPath}: ${text}`);
  }
  return JSON.parse(text);
}

async function waitForHealth(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/api/v1/health`);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${BASE_URL}/api/v1/health`);
}

async function seedFixtureData() {
  const { project } = await api('/api/v1/projects', {
    method: 'POST',
    body: JSON.stringify({ key: 'VIS', name: 'Visual QA Suite' }),
  });

  const { suite: authSuite } = await api(`/api/v1/projects/${project.id}/suites`, {
    method: 'POST',
    body: JSON.stringify({ title: 'Authentication', parentId: null }),
  });

  const { suite: checkoutSuite } = await api(`/api/v1/projects/${project.id}/suites`, {
    method: 'POST',
    body: JSON.stringify({ title: 'Checkout', parentId: null }),
  });

  await api(`/api/v1/projects/${project.id}/items`, {
    method: 'POST',
    body: JSON.stringify({
      kind: 'case',
      title: 'User login with valid credentials',
      priority: 'critical',
      suiteId: authSuite.id,
      tags: ['smoke', 'auth'],
      steps: [
        { action: 'Open login form', expectedResult: 'Form renders with email and password fields' },
        { action: 'Submit credentials', expectedResult: 'User is redirected to projects' },
      ],
    }),
  });

  await api(`/api/v1/projects/${project.id}/items`, {
    method: 'POST',
    body: JSON.stringify({
      kind: 'case',
      title: 'Checkout payment with card',
      priority: 'high',
      suiteId: checkoutSuite.id,
      tags: ['payments'],
      steps: [
        { action: 'Add item to cart', expectedResult: 'Cart badge increments' },
        { action: 'Pay with card', expectedResult: 'Order confirmation page appears' },
      ],
    }),
  });

  await api(`/api/v1/projects/${project.id}/items`, {
    method: 'POST',
    body: JSON.stringify({
      kind: 'checklist',
      title: 'Checkout UI smoke checklist',
      priority: 'medium',
      suiteId: checkoutSuite.id,
      checklistItems: [
        {
          section: 'Cart',
          title: 'Total price matches sum of items',
          expectedHint: 'Verify tax and shipping lines are included',
        },
        { section: 'Cart', title: 'Promo code input accepts uppercase' },
        { section: 'Payment', title: '3DS modal closes cleanly on cancel' },
      ],
    }),
  });

  const runDetail = await api(`/api/v1/projects/${project.id}/runs`, {
    method: 'POST',
    body: JSON.stringify({
      title: 'Release 2.0 Regression',
      environment: 'staging',
      includeAllActive: true,
    }),
  });

  const vis2 = runDetail.items.find((i) => i.snapshot.code === 'VIS-2');
  if (vis2) {
    await api(`/api/v1/run-items/${vis2.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'blocked',
        comment: 'Payment sandbox maintenance',
      }),
    });
  }

  const { plainTextToken } = await api(`/api/v1/projects/${project.id}/api-tokens`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Playwright Visual CI' }),
  });

  await api(`/api/v1/projects/${project.id}/automation/ingest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${plainTextToken}` },
    body: JSON.stringify({
      ciProvider: 'github',
      branch: 'main',
      commitSha: 'a1b2c3d4e5f6',
      buildNumber: '77',
      buildUrl: 'https://github.com/org/repo/actions/runs/77',
      linkedRunId: runDetail.run.id,
      results: [
        {
          title: '[VIS-1] User login with valid credentials',
          status: 'failed',
          durationMs: 420,
          retryCount: 1,
          errorMessage: 'Expected status 200, received 500',
          stackTrace: 'at auth.spec.ts:18:5',
          attachments: [
            {
              fileName: 'failure.png',
              mimeType: 'image/png',
              dataBase64: PNG_1X1_BASE64,
            },
          ],
        },
        {
          title: '[VIS-2] Checkout payment with card',
          status: 'passed',
          durationMs: 240,
        },
        {
          title: '[VIS-3] Checkout UI smoke checklist',
          status: 'passed',
          durationMs: 190,
        },
      ],
    }),
  });

  await fs.writeFile(
    SEED_PATH,
    JSON.stringify({ projectId: project.id, runId: runDetail.run.id }, null, 2),
    'utf8',
  );
}

async function main() {
  await fs.rm(DATA_DIR, { recursive: true, force: true });
  await fs.mkdir(UPLOAD_DIR, { recursive: true });

  const child = spawn('node', ['apps/server/dist/index.js'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR,
      UPLOAD_DIR,
      AUTH_MODE: 'single-user',
    },
  });

  const shutdown = (signal) => {
    if (!child.killed) {
      child.kill(signal);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  await waitForHealth();
  await seedFixtureData();
  console.log(`[visual-server] Ready & seeded at ${BASE_URL}`);
}

main().catch((err) => {
  console.error('[visual-server] Failed to start:', err);
  process.exit(1);
});
