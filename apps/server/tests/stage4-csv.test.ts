import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';
import {
  detectDelimiter,
  parseCsvRows,
  parseTestItemsFromCsv,
  sanitizeCsvCell,
  stringifyCsv,
  suggestColumnMapping,
  UTF8_BOM,
} from '../src/services/csvEngine.js';

describe('Stage 4: CSV Engine, Import Preview, Round-Trip & Upsert', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  it('parses RFC 4180 CSV with UTF-8 BOM, Cyrillic, auto-detected delimiters, and quoted newlines', () => {
    const commaCsv = `${UTF8_BOM}title,step_action,step_expected\r\n"Вход, тест","Открыть ""главную""\nНажать вход",Успех`;
    expect(detectDelimiter(commaCsv)).toBe(',');
    const parsedComma = parseCsvRows(commaCsv);
    expect(parsedComma.delimiter).toBe(',');
    expect(parsedComma.rows).toHaveLength(2);
    expect(parsedComma.rows[1]).toEqual([
      'Вход, тест',
      'Открыть "главную"\nНажать вход',
      'Успех',
    ]);

    const semiCsv = 'title;suite_path;tags\nПроверка;Авторизация / Вход;smoke;auth';
    expect(detectDelimiter(semiCsv)).toBe(';');
  });

  it('auto-maps TestRail and Qase column presets', () => {
    const testRailMap = suggestColumnMapping([
      'ID',
      'Section Hierarchy',
      'Title',
      'Preconditions',
      'Steps',
      'Expected Result',
      'Priority',
    ]);
    expect(testRailMap.code).toBe('ID');
    expect(testRailMap.suite_path).toBe('Section Hierarchy');
    expect(testRailMap.title).toBe('Title');
    expect(testRailMap.step_action).toBe('Steps');
    expect(testRailMap.step_expected).toBe('Expected Result');

    const qaseMap = suggestColumnMapping([
      'suite',
      'title',
      'steps_actions',
      'steps_result',
      'automation',
      'tags',
    ]);
    expect(qaseMap.suite_path).toBe('suite');
    expect(qaseMap.step_action).toBe('steps_actions');
    expect(qaseMap.step_expected).toBe('steps_result');
    expect(qaseMap.automation_status).toBe('automation');
  });

  it('protects against CSV Injection on formula prefixes', () => {
    expect(sanitizeCsvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('-1+1')).toBe("'-1+1");
    expect(sanitizeCsvCell('@HYPERLINK')).toBe("'@HYPERLINK");
    expect(sanitizeCsvCell('Normal text')).toBe('Normal text');

    const csv = stringifyCsv(['title'], [['=1+1'], ['Safe']]);
    expect(csv.startsWith(UTF8_BOM)).toBe(true);
    expect(csv).toContain("'=1+1");
  });

  it('exports UTF-8 BOM CSV, previews dry-run, and round-trips suites, cases, checklists, and tags', async () => {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    // Create source project with nested suites, 1 case, 1 checklist
    const p1 = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'SRC', name: 'Source' },
    });
    const p1Id = p1.json().project.id as string;

    const sParent = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/suites`,
      payload: { title: 'Авторизация' },
    });
    const sChild = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/suites`,
      payload: { parentId: sParent.json().suite.id, title: 'Вход' },
    });

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      payload: {
        suiteId: sChild.json().suite.id,
        kind: 'case',
        title: 'Успешный логин',
        priority: 'critical',
        tags: ['smoke', 'auth'],
        steps: [
          { action: 'Ввести логин', expectedResult: 'Поле заполнено' },
          { action: 'Нажать Войти', expectedResult: 'Открыт дашборд' },
        ],
      },
    });

    await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p1Id}/items`,
      payload: {
        suiteId: sParent.json().suite.id,
        kind: 'checklist',
        title: 'Чек-лист UI',
        priority: 'high',
        tags: ['ui'],
        checklistItems: [
          { section: 'Шапка', title: 'Логотип виден', expectedHint: 'SVG 200' },
          { section: 'Подвал', title: 'Версия указана' },
        ],
      },
    });

    // Export entire project
    const exportRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/export/csv`,
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.headers['content-type']).toContain('text/csv; charset=utf-8');
    const csvText = exportRes.body;
    expect(csvText.startsWith(UTF8_BOM)).toBe(true);

    // Export filtered by child suite -> only 1 case
    const childExport = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p1Id}/export/csv?suiteId=${sChild.json().suite.id}`,
    });
    const parsedChild = parseTestItemsFromCsv(childExport.body);
    expect(parsedChild.items).toHaveLength(1);
    expect(parsedChild.items[0]?.title).toBe('Успешный логин');

    // Create target project & preview dry-run
    const p2 = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'DST', name: 'Destination' },
    });
    const p2Id = p2.json().project.id as string;

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/csv/preview`,
      payload: { csvText },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().parsedItemsCount).toBe(2);
    expect(previewRes.json().caseCount).toBe(1);
    expect(previewRes.json().checklistCount).toBe(1);

    // Ensure preview did not mutate DST
    const beforeImport = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/items`,
    });
    expect(beforeImport.json().total).toBe(0);

    // Apply import in create mode
    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/csv`,
      payload: { csvText, mode: 'create' },
    });
    expect(importRes.statusCode).toBe(201);
    expect(importRes.json()).toMatchObject({
      createdCases: 1,
      createdChecklists: 1,
      updatedItems: 0,
      createdSuites: 2,
    });

    // Verify DST suites and items
    const dstSuites = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/suites`,
    });
    expect(dstSuites.json().suites).toHaveLength(2);

    const dstItems = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/items`,
    });
    expect(dstItems.json().total).toBe(2);

    // Upsert mode: update DST-1 title and add a new item
    const upsertCsv = [
      'code,kind,title,priority,step_action,step_expected',
      'DST-1,case,Успешный логин (Обновлён),high,Один шаг,Всё ок',
      ',case,Новый кейс из CSV,low,Проверить,Работает',
    ].join('\n');

    const upsertRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${p2Id}/import/csv`,
      payload: { csvText: upsertCsv, mode: 'upsert' },
    });
    expect(upsertRes.statusCode).toBe(201);
    expect(upsertRes.json()).toMatchObject({
      createdCases: 1,
      createdChecklists: 0,
      updatedItems: 1,
    });

    const dstAfterUpsert = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${p2Id}/items`,
    });
    expect(dstAfterUpsert.json().total).toBe(3);

    await app.close();
  });

  it('rejects CSV payloads larger than CSV_MAX_MB with 413', async () => {
    const config = loadConfig({
      DATABASE_URL: ':memory:',
      AUTH_MODE: 'single-user',
      CSV_MAX_MB: '0.001', // ~1 KB
    });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const p = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'LIM', name: 'Limit' },
    });
    const pId = p.json().project.id as string;

    const hugeCsv = `title\n${'a'.repeat(2500)}`;
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${pId}/import/csv/preview`,
      payload: { csvText: hugeCsv },
    });
    expect(res.statusCode).toBe(413);

    await app.close();
  });

  it('splits arrow expected hints in CSV checklist imports when expected column is empty', () => {
    const singleChkCsv = [
      'step_section,title,step_expected',
      'AUTH,Sign in with email -> Redirects to projects,',
      'AUTH,Sign out -> Returns to login screen,Already set',
    ].join('\n');

    const singleParsed = parseTestItemsFromCsv(singleChkCsv, {
      rowMode: 'single_checklist',
      defaultChecklistTitle: 'Checklist',
    });
    expect(singleParsed.items).toHaveLength(1);
    expect(singleParsed.items[0]!.checklistItems).toEqual([
      { section: 'AUTH', title: 'Sign in with email', expectedHint: 'Redirects to projects' },
      {
        section: 'AUTH',
        title: 'Sign out -> Returns to login screen',
        expectedHint: 'Already set',
      },
    ]);

    const itemsCsv = [
      'kind,title,step_section,step_action,step_expected',
      'checklist,Auth Checklist,AUTH,Open modal → Modal opens,',
    ].join('\n');
    const itemsParsed = parseTestItemsFromCsv(itemsCsv, { rowMode: 'items' });
    expect(itemsParsed.items[0]!.checklistItems).toEqual([
      { section: 'AUTH', title: 'Open modal', expectedHint: 'Modal opens' },
    ]);
  });
});
