import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildApp } from '../app.js';
import { loadConfig } from '../config.js';
import { createDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrate.js';

async function main() {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'testfed-bench-'));
  const dbPath = path.join(tmpDir, 'bench.db');

  const config = loadConfig({
    DATABASE_URL: `sqlite:${dbPath}`,
    AUTH_MODE: 'single-user',
    DATA_DIR: tmpDir,
  });

  const dbHandle = createDatabase(config);
  try {
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'BENCH', name: 'Benchmark 5K' },
    });
    const projectId = projRes.json().project.id as string;

    const tSeedStart = performance.now();
    const now = new Date().toISOString();

    await dbHandle.db.transaction().execute(async (trx) => {
      const suiteIds: string[] = [];
      for (let i = 0; i < 50; i++) {
        const sid = crypto.randomUUID();
        suiteIds.push(sid);
        await trx
          .insertInto('suites')
          .values({
            id: sid,
            project_id: projectId,
            parent_id: i >= 10 ? suiteIds[i % 10]! : null,
            title: `Suite ${i + 1}`,
            description: null,
            position: i,
            created_at: now,
            updated_at: now,
          })
          .execute();
      }

      for (let i = 1; i <= 5000; i++) {
        const isCase = i <= 3500;
        const itemId = crypto.randomUUID();
        const suiteId = suiteIds[i % suiteIds.length]!;
        await trx
          .insertInto('test_items')
          .values({
            id: itemId,
            project_id: projectId,
            suite_id: suiteId,
            code: `BENCH-${i}`,
            kind: isCase ? 'case' : 'checklist',
            title: isCase ? `Test Case-${i} Verification` : `Checklist-${i} Smoke`,
            description: null,
            preconditions: isCase ? 'User is logged in' : null,
            priority: i % 4 === 0 ? 'critical' : i % 3 === 0 ? 'high' : 'medium',
            status: 'active',
            automation_status: 'manual',
            position: i,
            deleted_at: null,
            created_by: null,
            updated_by: null,
            created_at: now,
            updated_at: now,
          })
          .execute();

        if (isCase) {
          await trx
            .insertInto('test_steps')
            .values([
              {
                id: crypto.randomUUID(),
                test_item_id: itemId,
                position: 0,
                action: `Open page ${i}`,
                expected_result: 'Page renders',
              },
              {
                id: crypto.randomUUID(),
                test_item_id: itemId,
                position: 1,
                action: 'Submit form',
                expected_result: 'Saved',
              },
            ])
            .execute();
        } else {
          await trx
            .insertInto('checklist_items')
            .values([
              {
                id: crypto.randomUUID(),
                test_item_id: itemId,
                section: 'UI',
                position: 0,
                title: 'Header visible',
                expected_hint: null,
              },
              {
                id: crypto.randomUUID(),
                test_item_id: itemId,
                section: 'API',
                position: 1,
                title: 'Returns 200',
                expected_hint: null,
              },
              {
                id: crypto.randomUUID(),
                test_item_id: itemId,
                section: 'Auth',
                position: 2,
                title: 'Cookie set',
                expected_hint: null,
              },
            ])
            .execute();
        }
      }
    });

    const seedMs = performance.now() - tSeedStart;

    const tSuitesStart = performance.now();
    const suitesRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/suites`,
    });
    const suitesMs = performance.now() - tSuitesStart;

    const tSearchStart = performance.now();
    const searchRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items?q=case-3400`,
    });
    const searchMs = performance.now() - tSearchStart;

    const tExportStart = performance.now();
    const exportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/export/csv`,
    });
    const exportMs = performance.now() - tExportStart;

    const rssMb = process.memoryUsage().rss / (1024 * 1024);

    console.log(
      JSON.stringify(
        {
          itemsSeeded: 5000,
          seedMs: Math.round(seedMs),
          suitesCount: suitesRes.json().suites.length,
          suitesMs: Math.round(suitesMs),
          searchMatches: searchRes.json().total,
          searchMs: Math.round(searchMs),
          csvBytes: Buffer.byteLength(exportRes.body, 'utf8'),
          exportCsvMs: Math.round(exportMs),
          rssMb: Number(rssMb.toFixed(1)),
        },
        null,
        2,
      ),
    );

    await app.close();
  } finally {
    await dbHandle.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
