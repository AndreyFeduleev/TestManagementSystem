import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 10: XLSX Export & Import (Round-Trip, Upsert & Security)', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  async function setupApp(csvMaxMb = 10) {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      CSV_MAX_MB: String(csvMaxMb),
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });
    return { app };
  }

  it('exports XLSX with formula sanitization, imports (create & upsert) into target project', async () => {
    const { app } = await setupApp();
    try {
      const p1Res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'XSRC', name: 'XLSX Source' },
      });
      expect(p1Res.statusCode).toBe(201);
      const p1Id = p1Res.json().project.id;

      const sRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/suites`,
        payload: { title: 'Billing' },
      });
      expect(sRes.statusCode).toBe(201);
      const suiteId = sRes.json().suite.id;

      await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/items`,
        payload: {
          suiteId,
          kind: 'case',
          title: 'Calculate invoice total',
          description: '=SUM(1,2)',
          priority: 'critical',
          status: 'active',
          tags: ['billing', 'smoke'],
          steps: [
            { action: 'Open invoice', expectedResult: 'Total shown' },
            { action: 'Apply discount', expectedResult: 'Total updated' },
          ],
        },
      });

      await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p1Id}/items`,
        payload: {
          suiteId,
          kind: 'checklist',
          title: 'Payment smoke',
          checklistItems: [
            { section: 'Card', title: 'Visa accepted', expectedHint: '200 OK' },
            { section: 'Card', title: 'Receipt sent', expectedHint: 'Email queued' },
          ],
        },
      });

      // Export XLSX
      const exportRes = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${p1Id}/export/xlsx`,
      });
      expect(exportRes.statusCode).toBe(200);
      expect(exportRes.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      const xlsxBuf = exportRes.rawPayload;
      expect(xlsxBuf[0]).toBe(0x50);
      expect(xlsxBuf[1]).toBe(0x4b);

      // Verify formula cell sanitization inside generated workbook
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(xlsxBuf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0]!;
      expect(ws.getRow(2).getCell(5).value).toBe("'=SUM(1,2)");

      // Import XLSX into second project (create)
      const p2Res = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'XDST', name: 'XLSX Target' },
      });
      const p2Id = p2Res.json().project.id;

      const importCreateRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p2Id}/import/xlsx`,
        payload: {
          mode: 'create',
          dataBase64: xlsxBuf.toString('base64'),
        },
      });
      expect(importCreateRes.statusCode).toBe(200);
      expect(importCreateRes.json()).toMatchObject({
        createdCases: 1,
        createdChecklists: 1,
        updatedItems: 0,
        createdSuites: 1,
      });

      // Export from XDST (with XDST-* codes) and re-import with upsert
      const dstExport = await app.inject({
        method: 'GET',
        url: `/api/v1/projects/${p2Id}/export/xlsx`,
      });
      expect(dstExport.statusCode).toBe(200);

      const importUpsertRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${p2Id}/import/xlsx`,
        payload: {
          mode: 'upsert',
          dataBase64: dstExport.rawPayload.toString('base64'),
        },
      });
      expect(importUpsertRes.statusCode).toBe(200);
      expect(importUpsertRes.json()).toMatchObject({
        createdCases: 0,
        createdChecklists: 0,
        updatedItems: 2,
      });
    } finally {
      await app.close();
    }
  });

  it('rejects invalid non-ZIP payload (400) and oversized XLSX payload (413)', async () => {
    const { app } = await setupApp(1);
    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/v1/projects',
        payload: { key: 'XERR', name: 'XLSX Errors' },
      });
      const projectId = pRes.json().project.id;

      const badRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/import/xlsx`,
        payload: {
          mode: 'create',
          dataBase64: Buffer.from('not-a-zip-file').toString('base64'),
        },
      });
      expect(badRes.statusCode).toBe(400);

      const bigBuf = Buffer.alloc(1024 * 1024 + 64, 0x50);
      const tooBigRes = await app.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/import/xlsx`,
        payload: {
          mode: 'create',
          dataBase64: bigBuf.toString('base64'),
        },
      });
      expect(tooBigRes.statusCode).toBe(413);
    } finally {
      await app.close();
    }
  });
});
