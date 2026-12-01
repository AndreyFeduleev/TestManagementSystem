import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDatabase, type DbHandle } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrate.js';

describe('Stage 17: Smart 3-Step CSV & XLSX Import Wizard', () => {
  const handles: DbHandle[] = [];

  afterEach(async () => {
    while (handles.length > 0) {
      const h = handles.pop();
      if (h) await h.close();
    }
  });

  async function createAppAndProject() {
    const config = loadConfig({ DATABASE_URL: ':memory:', AUTH_MODE: 'single-user' });
    const dbHandle = createDatabase(config);
    handles.push(dbHandle);
    await runMigrations(dbHandle.db);
    const app = await buildApp({ config, dbHandle });

    const projRes = await app.inject({
      method: 'POST',
      url: '/api/v1/projects',
      payload: { key: 'SMART', name: 'Smart Import Project' },
    });
    expect(projRes.statusCode).toBe(201);
    const projectId = projRes.json().project.id as string;
    return { app, dbHandle, projectId };
  }

  it('auto-maps Russian headers, normalizes RU priorities, splits multiline steps, and merges extra columns', async () => {
    const { app, projectId } = await createAppAndProject();

    const csvText = [
      'Модуль;Проверка;Что сделать;ОР;Важность;Автор;Ссылка на ТЗ',
      'Авторизация;Вход по паролю;"1. Открыть /login\n2. Ввести верный пароль";"Открыта форма\nОткрыты проекты";Критический;Иван Петров;https://wiki.corp/SPEC-1',
      ';Проверка выхода из системы;"Нажать Выход";"Переход на /login";Высокий;Мария;SPEC-2',
    ].join('\n');

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/csv/preview`,
      payload: {
        csvText,
        mergeToDescription: ['Автор', 'Ссылка на ТЗ'],
        splitMultilineSteps: true,
        defaultSuitePath: 'Регресс',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();

    expect(preview.detectedDelimiter).toBe(';');
    expect(preview.suggestedMapping).toMatchObject({
      suite_path: 'Модуль',
      title: 'Проверка',
      step_action: 'Что сделать',
      step_expected: 'ОР',
      priority: 'Важность',
    });
    expect(preview.sampleRows.length).toBe(2);
    expect(preview.parsedItemsCount).toBe(2);
    expect(preview.previewItems[0].priority).toBe('critical');
    expect(preview.previewItems[0].suitePath).toBe('Авторизация');
    expect(preview.previewItems[0].steps).toEqual([
      { action: '1. Открыть /login', expectedResult: 'Открыта форма' },
      { action: '2. Ввести верный пароль', expectedResult: 'Открыты проекты' },
    ]);
    expect(preview.previewItems[0].description).toContain('Автор: Иван Петров');
    expect(preview.previewItems[0].description).toContain('Ссылка на ТЗ: https://wiki.corp/SPEC-1');

    // Second row had empty Модуль -> inherits defaultSuitePath
    expect(preview.previewItems[1].priority).toBe('high');
    expect(preview.previewItems[1].suitePath).toBe('Регресс');

    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/csv`,
      payload: {
        csvText,
        mode: 'create',
        mergeToDescription: ['Автор', 'Ссылка на ТЗ'],
        splitMultilineSteps: true,
        defaultSuitePath: 'Регресс',
      },
    });
    expect(importRes.statusCode).toBe(201);
    expect(importRes.json().createdCases).toBe(2);
    expect(importRes.json().createdSuites).toBe(2);
  });

  it('combines arbitrary checklist rows into a single checklist in rowMode=single_checklist', async () => {
    const { app, projectId } = await createAppAndProject();

    const csvText = [
      'Блок;Что проверить;Ожидаемый результат',
      'Шапка;Логотип отображается;SVG без искажений',
      'Шапка;Переключатель языка;Меняет RU/EN',
      'Подвал;Копирайт актуален;Текущий год',
    ].join('\n');

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/csv/preview`,
      payload: {
        csvText,
        rowMode: 'single_checklist',
        defaultChecklistTitle: 'UI Smoke Чек-лист',
        defaultSuitePath: 'Smoke',
        defaultPriority: 'high',
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.errors).toEqual([]);
    expect(preview.parsedItemsCount).toBe(1);
    expect(preview.checklistCount).toBe(1);
    expect(preview.previewItems[0]).toMatchObject({
      kind: 'checklist',
      title: 'UI Smoke Чек-лист',
      suitePath: 'Smoke',
      priority: 'high',
    });
    expect(preview.previewItems[0].checklistItems).toEqual([
      { section: 'Шапка', title: 'Логотип отображается', expectedHint: 'SVG без искажений' },
      { section: 'Шапка', title: 'Переключатель языка', expectedHint: 'Меняет RU/EN' },
      { section: 'Подвал', title: 'Копирайт актуален', expectedHint: 'Текущий год' },
    ]);

    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/csv`,
      payload: {
        csvText,
        mode: 'create',
        rowMode: 'single_checklist',
        defaultChecklistTitle: 'UI Smoke Чек-лист',
        defaultSuitePath: 'Smoke',
        defaultPriority: 'high',
      },
    });
    expect(importRes.statusCode).toBe(201);
    expect(importRes.json().createdChecklists).toBe(1);
  });

  it('previews and imports a specific worksheet from multi-sheet XLSX with custom mapping & extra column merge', async () => {
    const { app, projectId } = await createAppAndProject();

    const wb = new ExcelJS.Workbook();
    const readme = wb.addWorksheet('Info');
    readme.addRow(['Readme', 'Notes']);
    readme.addRow(['Do not import this tab', 'Meta']);

    const smoke = wb.addWorksheet('SmokeCases');
    smoke.addRow(['CustomCol_Name', 'CustomCol_Area', 'CustomCol_Owner', 'Важность']);
    smoke.addRow(['Оплата картой', 'Checkout', 'QA Team', 'Средний']);
    smoke.addRow(['Возврат средств', 'Checkout', 'Lead QA', 'Критический']);

    const dataBase64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');

    const previewRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/xlsx/preview`,
      payload: {
        dataBase64,
        sheetName: 'SmokeCases',
        columnMap: {
          title: 'CustomCol_Name',
          suite_path: 'CustomCol_Area',
        },
        mergeToDescription: ['CustomCol_Owner'],
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.sheetNames).toEqual(['Info', 'SmokeCases']);
    expect(preview.selectedSheet).toBe('SmokeCases');
    expect(preview.parsedItemsCount).toBe(2);
    expect(preview.sampleRows[0]).toEqual(['Оплата картой', 'Checkout', 'QA Team', 'Средний']);
    expect(preview.previewItems[0].title).toBe('Оплата картой');
    expect(preview.previewItems[0].description).toContain('CustomCol_Owner: QA Team');
    expect(preview.previewItems[1].priority).toBe('critical');

    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/xlsx`,
      payload: {
        mode: 'create',
        dataBase64,
        sheetName: 'SmokeCases',
        columnMap: {
          title: 'CustomCol_Name',
          suite_path: 'CustomCol_Area',
        },
        mergeToDescription: ['CustomCol_Owner'],
      },
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json().createdCases).toBe(2);
  });

  it('persists inline user edits from Step 3 via JSON import endpoint', async () => {
    const { app, projectId } = await createAppAndProject();

    const editedItems = [
      {
        kind: 'case',
        title: 'Отредактированный пользователем кейс',
        suitePath: 'Оплата / SberPay',
        description: 'Автор: QA Lead',
        preconditions: null,
        priority: 'critical',
        status: 'active',
        automationStatus: 'manual',
        tags: ['smoke'],
        steps: [{ action: 'Нажать Оплатить', expectedResult: 'Чек сформирован' }],
        checklistItems: [],
      },
    ];

    const importRes = await app.inject({
      method: 'POST',
      url: `/api/v1/projects/${projectId}/import/json`,
      payload: {
        mode: 'create',
        bundle: { items: editedItems },
      },
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json().createdCases).toBe(1);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/v1/projects/${projectId}/items`,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().items[0].title).toBe('Отредактированный пользователем кейс');
    expect(listRes.json().items[0].priority).toBe('critical');
  });
});
