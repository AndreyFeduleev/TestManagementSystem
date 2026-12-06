import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import { parseMarkdownToImportItems } from '../src/services/formatsService.js';

describe('Stage 20: Markdown Import/Export Parity & Nested Suite Reorder', () => {
  const handles: DbHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) await fs.rm(dir, { recursive: true, force: true });
    }
  });

  async function setupSingleUserApp() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-stage20-'));
    tempDirs.push(dir);
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      ATTACHMENTS_DIR: dir,
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    return { app, dbHandle };
  }

  it('supports Markdown export -> preview -> import round-trip, filter parity, generic checklist MD, and upsert', async () => {
    const { app } = await setupSingleUserApp();

    // Create source project with nested suites, a case, and a checklist
    const p1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'SRC', name: 'Source Project' },
    });
    expect(p1Res.statusCode).toBe(201);
    const p1Id = p1Res.json().project.id as string;

    const sAuthRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/suites`,
      payload: { title: 'Auth' },
    });
    const sAuthId = sAuthRes.json().suite.id as string;

    const sLoginRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/suites`,
      payload: { title: 'Login', parentId: sAuthId },
    });
    const sLoginId = sLoginRes.json().suite.id as string;

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      payload: {
        kind: 'case',
        suiteId: sLoginId,
        title: 'User can sign in',
        priority: 'high',
        preconditions: 'Account exists',
        steps: [
          { action: 'Open /login', expectedResult: 'Form shown' },
          { action: 'Submit credentials', expectedResult: 'Redirected to home' },
        ],
      },
    });

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      payload: {
        kind: 'checklist',
        suiteId: sAuthId,
        title: 'Auth Smoke Checklist',
        priority: 'medium',
        checklistItems: [
          { section: 'Session', title: 'Logout clears cookie', expectedHint: '401 on /me' },
          { section: 'Session', title: 'Remember me persists', expectedHint: null },
        ],
      },
    });

    // Export full Markdown
    const mdExportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/export/markdown`,
    });
    expect(mdExportRes.statusCode).toBe(200);
    const exportedMd = mdExportRes.body;
    expect(exportedMd).toContain('User can sign in');
    expect(exportedMd).toContain('Auth Smoke Checklist');

    // Export filtered Markdown (kind=case&priority=high) should exclude checklist
    const mdFilteredRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/export/markdown?kind=case&priority=high`,
    });
    expect(mdFilteredRes.statusCode).toBe(200);
    expect(mdFilteredRes.body).toContain('User can sign in');
    expect(mdFilteredRes.body).not.toContain('Auth Smoke Checklist');

    // Export filtered JSON & CSV & XLSX also succeed with filters
    const jsonFilteredRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/export/json?kind=checklist`,
    });
    expect(jsonFilteredRes.statusCode).toBe(200);
    expect(jsonFilteredRes.json().items).toHaveLength(1);
    expect(jsonFilteredRes.json().items[0].kind).toBe('checklist');

    // Create target project and preview exported Markdown
    const p2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'DST', name: 'Target Project' },
    });
    const p2Id = p2Res.json().project.id as string;

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/markdown/preview`,
      payload: { markdownText: exportedMd },
    });
    expect(previewRes.statusCode).toBe(200);
    const previewBody = previewRes.json();
    expect(previewBody.totalParsedCount).toBe(2);
    expect(previewBody.items).toHaveLength(2);

    // Import into target project
    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/markdown`,
      payload: { mode: 'create', markdownText: exportedMd },
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json().createdCases).toBe(1);
    expect(importRes.json().createdChecklists).toBe(1);
    expect(importRes.json().createdSuites).toBeGreaterThanOrEqual(2);

    // Generic markdown checklist import
    const genericMd = `# Release\n## Smoke Checks\n- [ ] Check A -> Expected A\n- [ ] Check B\n`;
    const genericImportRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/markdown`,
      payload: { mode: 'create', markdownText: genericMd },
    });
    expect(genericImportRes.statusCode).toBe(200);
    expect(genericImportRes.json().createdChecklists).toBe(1);

    // Upsert by code
    const itemsRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/items`,
    });
    const importedCase = (itemsRes.json().items as Array<{ code: string; kind: string; title: string }>).find(
      (i) => i.kind === 'case',
    );
    expect(importedCase).toBeDefined();

    const upsertMd = `## Auth / Login\n### [${importedCase!.code}] User can sign in (Updated)\n- Priority: critical\n1. Step 1 -> Ok\n`;
    const upsertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/markdown`,
      payload: { mode: 'upsert', markdownText: upsertMd },
    });
    expect(upsertRes.statusCode).toBe(200);
    expect(upsertRes.json().updatedItems).toBe(1);

    await app.close();
  });

  it('reorders nested suites, moves subfolders to root, and rejects cycles with 400', async () => {
    const { app } = await setupSingleUserApp();

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'TREE', name: 'Suite Tree Project' },
    });
    const projectId = pRes.json().project.id as string;

    const parentARes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      payload: { title: 'Parent A' },
    });
    const parentAId = parentARes.json().suite.id as string;

    const childA1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      payload: { title: 'Child A1', parentId: parentAId },
    });
    const childA1Id = childA1Res.json().suite.id as string;

    const parentBRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites`,
      payload: { title: 'Parent B' },
    });
    const parentBId = parentBRes.json().suite.id as string;

    // 1. Move Child A1 out to root at position 0
    const moveRootRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites/reorder`,
      payload: { suiteId: childA1Id, targetParentId: null, position: 0 },
    });
    expect(moveRootRes.statusCode).toBe(200);
    expect(moveRootRes.json().ok).toBe(true);

    const listAfterRootRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/suites`,
    });
    const suitesAfterRoot = listAfterRootRes.json().suites as Array<{
      id: string;
      parentId: string | null;
      position: number;
    }>;
    const movedChild = suitesAfterRoot.find((s) => s.id === childA1Id);
    expect(movedChild?.parentId).toBeNull();
    expect(movedChild?.position).toBe(0);

    // 2. Move Parent B inside Parent A at position 0
    const moveInsideRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites/reorder`,
      payload: { suiteId: parentBId, targetParentId: parentAId, position: 0 },
    });
    expect(moveInsideRes.statusCode).toBe(200);
    expect(moveInsideRes.json().ok).toBe(true);

    const listAfterNestRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/suites`,
    });
    const suitesAfterNest = listAfterNestRes.json().suites as Array<{
      id: string;
      parentId: string | null;
      position: number;
    }>;
    const nestedB = suitesAfterNest.find((s) => s.id === parentBId);
    expect(nestedB?.parentId).toBe(parentAId);

    // 3. Attempting to move Parent A inside its own child Parent B must fail with 400
    const cycleRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/suites/reorder`,
      payload: { suiteId: parentAId, targetParentId: parentBId, position: 0 },
    });
    expect(cycleRes.statusCode).toBe(400);

    await app.close();
  });

  it('splits arrow expected hints cleanly in Markdown checklist items and numbered steps', () => {
    const md = `## Auth & Login

### Login works
- **Type:** Case | **Priority:** high

**Steps:**
1. Open login page -> Form is visible
2. Submit valid credentials → Dashboard opens

### Smoke Checklist
- **Type:** Checklist | **Priority:** medium

**Checklist:**
- [ ] [Auth] Sign in with email -> Redirects to projects
- [ ] [Auth] Sign out → Returns to login screen
- [ ] [Auth] Remember me — _Session stays active_
`;
    const { items } = parseMarkdownToImportItems(md);
    expect(items).toHaveLength(2);

    const tc = items[0]!;
    expect(tc.kind).toBe('case');
    expect(tc.steps).toEqual([
      { action: 'Open login page', expectedResult: 'Form is visible' },
      { action: 'Submit valid credentials', expectedResult: 'Dashboard opens' },
    ]);

    const chk = items[1]!;
    expect(chk.kind).toBe('checklist');
    expect(chk.checklistItems).toEqual([
      { section: 'Auth', title: 'Sign in with email', expectedHint: 'Redirects to projects' },
      { section: 'Auth', title: 'Sign out', expectedHint: 'Returns to login screen' },
      { section: 'Auth', title: 'Remember me', expectedHint: 'Session stays active' },
    ]);
  });
});
