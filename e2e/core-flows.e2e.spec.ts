import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SEED_PATH = '/tmp/testfed-visual-e2e/seed.json';

function readSeed(): { projectId: string; runId: string } {
  const raw = fs.readFileSync(SEED_PATH, 'utf8');
  return JSON.parse(raw) as { projectId: string; runId: string };
}

async function prepareRuPage(page: Page): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.addInitScript(() => {
    window.localStorage.setItem('testfed_lang', 'ru');
    window.localStorage.setItem('testfed_theme', 'light');
  });

  return errors;
}

test.describe('Core User Flows E2E (v1.0.0 Quality Gate)', () => {
  test('creates custom field, shared step, test case using both, and verifies in detail sheet', async ({
    page,
  }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    // 1. Add a project custom field via Settings
    await page.goto('/settings');
    await expect(page.getByText('Кастомные поля проекта')).toBeVisible();
    await page.getByPlaceholder('Например: Модуль или Ссылка на ТЗ').fill('Компонент');
    await page.getByRole('button', { name: 'Добавить поле' }).click();
    await expect(page.getByText('Компонент').first()).toBeVisible();

    // 2. Open Repository and create a Shared Step block
    await page.goto(`/projects/${projectId}/repository`);
    await page.getByRole('button', { name: 'Общие шаги' }).click();
    const ssDialog = page.getByRole('dialog');
    await expect(ssDialog).toBeVisible();
    await ssDialog.getByRole('button', { name: 'Новый блок шагов' }).click();
    await ssDialog.getByPlaceholder('Например: Авторизация администратора').fill('Вход в систему');
    await ssDialog.getByPlaceholder('Действие').first().fill('Открыть /login и ввести пароль');
    await ssDialog.getByPlaceholder('Ожидаемый результат').first().fill('Открывается главная');
    await ssDialog.getByRole('button', { name: 'Сохранить' }).click();
    await expect(ssDialog.getByText('Вход в систему')).toBeVisible();
    await page.keyboard.press('Escape');

    // 3. Create a Test Case referencing the Shared Step and filling the Custom Field
    await page.getByRole('button', { name: '+ Тест-кейс' }).click();
    await page.locator('form input[required]').first().fill('E2E Оплата заказа');
    // Fill custom field input for 'Компонент'
    await page.locator('label', { hasText: 'Компонент' }).locator('..').locator('input').fill('Checkout');
    // Insert shared step
    await page.getByRole('combobox').filter({ hasText: 'Вставить общий шаг' }).click();
    await page.getByRole('option', { name: /Вход в систему/ }).click();
    await page.getByRole('button', { name: 'Сохранить' }).click();

    // 4. Open newly created case detail sheet
    await expect(page.getByText('E2E Оплата заказа').first()).toBeVisible();
    await page.getByText('E2E Оплата заказа').first().click();

    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Checkout', { exact: true })).toBeVisible();
    await expect(sheet.getByText(/Общий шаг: Вход в систему/)).toBeVisible();
    await expect(sheet.getByText('Открыть /login и ввести пароль')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('uses Cmd+K global search to jump to a test case and manages comments', async ({ page }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/repository`);
    // Open Command Palette via header trigger
    await page.getByRole('button', { name: 'Поиск...' }).click();
    const palette = page.getByRole('dialog', { name: 'Global search' });
    await expect(palette).toBeVisible();

    await palette.locator('input').fill('VIS-1');
    await expect(palette.getByText('VIS-1')).toBeVisible();
    await palette.locator('input').press('Enter');

    // Detail sheet should open via ?item= deep link
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByText('Комментарии')).toBeVisible();
    await sheet.getByPlaceholder('Напишите комментарий к кейсу...').fill('Проверить на мобильном');
    await sheet.getByRole('button', { name: 'Отправить' }).click();
    await expect(sheet.getByText('Проверить на мобильном')).toBeVisible();

    // Delete the comment
    await sheet.getByTitle('Удалить').click();
    await expect(sheet.getByText('Проверить на мобильном')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('creates a public read-only report share link, verifies unauthenticated access, and revokes it', async ({
    page,
    request,
  }) => {
    const { runId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/runs/${runId}`);
    await expect(page.getByRole('button', { name: 'Поделиться' })).toBeVisible();
    await page.getByRole('button', { name: 'Поделиться' }).click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByPlaceholder('Название ссылки (необяз.)').fill('E2E Stakeholder');
    await dialog.getByRole('button', { name: 'Создать ссылку' }).click();

    await expect(dialog.getByText('E2E Stakeholder')).toBeVisible();
    const shareAnchor = dialog.locator('a[href^="/r/"]').first();
    const shareHref = await shareAnchor.getAttribute('href');
    expect(shareHref).toMatch(/^\/r\//);

    // Fetch public report URL directly without session cookies
    const pubRes = await request.get(shareHref!);
    expect(pubRes.status()).toBe(200);
    expect(pubRes.headers()['content-type']).toContain('text/html');
    const html = await pubRes.text();
    expect(html).toContain('Testfed');

    // Revoke this exact share link (click trash button inside the share row)
    const shareRow = dialog.locator(`a[href="${shareHref}"]`).locator('../..');
    await shareRow.locator('button').last().click();
    await expect(dialog.locator(`a[href="${shareHref}"]`)).toHaveCount(0);

    // Revoked link must now return 404
    await expect
      .poll(async () => (await request.get(shareHref!)).status(), { timeout: 5000 })
      .toBe(404);
    expect(errors).toEqual([]);
  });

  test('creates a test plan and opens Run Comparison Diff modal', async ({ page, request }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    // Ensure at least 2 runs exist for comparison
    const r2 = await request.post(`/api/v1/projects/${projectId}/runs`, {
      data: { title: 'E2E Second Run', environment: 'staging' },
    });
    expect(r2.status()).toBe(201);

    await page.goto(`/projects/${projectId}/runs`);
    // Create Test Plan (inline form in RunsPage)
    await page.getByRole('button', { name: '+ Тест-план' }).click();
    await page.getByPlaceholder('Например: Релиз v0.8.0').fill('Release v1.0');
    await page.getByRole('button', { name: 'Создать', exact: true }).click();
    await expect(page.getByText('Release v1.0').first()).toBeVisible();

    // Open Compare Runs modal
    await page.getByRole('button', { name: 'Сравнить прогоны' }).click();
    const cmpDialog = page.getByRole('dialog');
    await expect(cmpDialog).toBeVisible();
    await expect(cmpDialog.getByText('Сравнение прогонов')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test('renders Project Dashboard with KPI cards and zero overflow', async ({ page }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/dashboard`);
    await expect(page.getByText('Покрытие авто-тестами')).toBeVisible();
    await expect(page.getByText('Всего тестов')).toBeVisible();
    await expect(page.getByText('Открытые прогоны')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test('runner UX: status toggle/uncheck, cyclic next-untested, checklist keyboard nav, and unassigned filter hiding', async ({
    page,
    request,
  }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    const c1 = await request.post(`/api/v1/projects/${projectId}/items`, {
      data: { kind: 'case', title: 'E2E Nav Case 1', priority: 'medium' },
    });
    const c2 = await request.post(`/api/v1/projects/${projectId}/items`, {
      data: { kind: 'case', title: 'E2E Nav Case 2', priority: 'medium' },
    });
    const chk = await request.post(`/api/v1/projects/${projectId}/items`, {
      data: {
        kind: 'checklist',
        title: 'E2E Nav Checklist',
        priority: 'medium',
        checklistItems: [
          { section: 'AUTH', title: 'Check Alpha', expectedHint: 'Alpha ok' },
          { section: 'AUTH', title: 'Check Beta', expectedHint: null },
        ],
      },
    });
    expect(c1.status()).toBe(201);
    expect(c2.status()).toBe(201);
    expect(chk.status()).toBe(201);

    const itemIds = [
      (await c1.json()).item.id as string,
      (await c2.json()).item.id as string,
      (await chk.json()).item.id as string,
    ];

    const runRes = await request.post(`/api/v1/projects/${projectId}/runs`, {
      data: { title: 'E2E Runner UX', environment: 'staging', itemIds },
    });
    expect(runRes.status()).toBe(201);
    const runId = (await runRes.json()).run.id as string;

    await page.goto(`/runs/${runId}`);
    await expect(page.getByRole('heading', { name: 'E2E Nav Case 1' })).toBeVisible();

    // 1. Toggle status Passed -> Untested by clicking active button
    await page.getByRole('button', { name: /Успешно/ }).last().click();
    await expect(page.getByRole('button', { name: 'Не пройден (2)' })).toBeVisible();
    await page.getByRole('button', { name: /Успешно/ }).last().click();
    await expect(page.getByRole('button', { name: 'Не пройден (3)' })).toBeVisible();

    // 2. Cyclic next-untested visits all 3 items without ping-ponging
    const nextBtn = page.getByRole('button', { name: /Следующий непройденный/ });
    await nextBtn.click();
    await expect(page.getByRole('heading', { name: 'E2E Nav Case 2' })).toBeVisible();
    await nextBtn.click();
    await expect(page.getByRole('heading', { name: 'E2E Nav Checklist' })).toBeVisible();
    await nextBtn.click();
    await expect(page.getByRole('heading', { name: 'E2E Nav Case 1' })).toBeVisible();

    // 3. Checklist keyboard navigation (ArrowDown + Space)
    await page.getByText('E2E Nav Checklist').first().click();
    await expect(page.getByRole('heading', { name: 'E2E Nav Checklist' })).toBeVisible();
    const firstCheckBtn = page.locator('[data-checklist-idx="0"] button[aria-pressed]').first();
    await expect(firstCheckBtn).toHaveAttribute('aria-pressed', 'false');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(firstCheckBtn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await expect(firstCheckBtn).toHaveAttribute('aria-pressed', 'false');

    // 4. Unassigned filter disappears once all items in the run are assigned
    const singleRunRes = await request.post(`/api/v1/projects/${projectId}/runs`, {
      data: { title: 'E2E Assigned Filter', itemIds: [itemIds[0]!] },
    });
    const singleRunId = (await singleRunRes.json()).run.id as string;
    await page.goto(`/runs/${singleRunId}`);
    await expect(page.getByRole('button', { name: 'Без исполнителя' })).toBeVisible();
    await page.getByRole('button', { name: 'Взять себе' }).click();
    await expect(page.getByRole('button', { name: 'Без исполнителя' })).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('repository & editor UX: Escape closes editor and Delete works from detail sheet & editor modal', async ({
    page,
    request,
  }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    const d1 = await request.post(`/api/v1/projects/${projectId}/items`, {
      data: { kind: 'case', title: 'E2E Delete Sheet', priority: 'low' },
    });
    const d2 = await request.post(`/api/v1/projects/${projectId}/items`, {
      data: { kind: 'case', title: 'E2E Delete Editor', priority: 'low' },
    });
    expect(d1.status()).toBe(201);
    expect(d2.status()).toBe(201);

    await page.goto(`/projects/${projectId}/repository`);

    // Escape closes editor modal
    await page.getByRole('button', { name: '+ Тест-кейс' }).click();
    await expect(page.getByRole('heading', { name: 'Новый тест-кейс' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: 'Новый тест-кейс' })).toHaveCount(0);

    // Delete from ItemDetailSheet
    await page.getByText('E2E Delete Sheet').first().click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await sheet.getByRole('button', { name: 'Удалить', exact: true }).click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(page.getByText('E2E Delete Sheet')).toHaveCount(0);

    // Delete from ItemEditorModal
    await page.getByText('E2E Delete Editor').first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Изменить' }).first().click();
    await expect(page.getByRole('heading', { name: /Редактировать тест-кейс/ })).toBeVisible();
    await page.getByRole('button', { name: 'Удалить', exact: true }).last().click();
    await page.getByRole('dialog').last().getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(page.getByText('E2E Delete Editor')).toHaveCount(0);

    expect(errors).toEqual([]);
  });

  test('import modal UX: file clear button and live step-3 item counter on row delete', async ({
    page,
  }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/repository`);
    await page.getByRole('button', { name: 'Импорт' }).click();

    await expect(page.getByRole('heading', { name: 'Импорт тест-кейсов и чек-листов' })).toBeVisible();

    await page.getByRole('button', { name: 'MD', exact: true }).click();
    await page.getByRole('button', { name: 'Вставить пример MD' }).click();
    await page.getByRole('button', { name: /Далее: проверка и правка/ }).click();

    await expect(page.getByRole('button', { name: 'Импортировать (2)' })).toBeVisible();
    await page.locator('tbody tr').first().locator('button').last().click();
    await expect(page.getByRole('button', { name: 'Импортировать (1)' })).toBeVisible();

    await page.getByRole('button', { name: /Назад/ }).click();
    await page.getByText('Очистить', { exact: true }).click();
    await expect(page.getByText('Очистить', { exact: true })).toHaveCount(0);

    expect(errors).toEqual([]);
  });
});
