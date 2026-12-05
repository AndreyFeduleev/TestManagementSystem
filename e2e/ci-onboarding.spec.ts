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

test.describe('CI Onboarding Modal (Upload, GitHub Pull Sync, Guided Push)', () => {
  test('uploads raw playwright-report.json directly in browser', async ({ page }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/automation`);
    await expect(page.getByRole('button', { name: 'Подключить / Загрузить CI' })).toBeVisible();
    await page.getByRole('button', { name: 'Подключить / Загрузить CI' }).click();

    const sampleReport = {
      suites: [
        {
          title: 'e2e-upload.spec.ts',
          file: 'tests/e2e-upload.spec.ts',
          specs: [
            {
              title: '[VIS-1] Visual E2E Upload Check',
              tags: [],
              tests: [
                {
                  projectName: 'chromium',
                  status: 'expected',
                  results: [{ status: 'passed', duration: 245, retry: 0 }],
                },
              ],
            },
          ],
        },
      ],
    };

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const fileInput = dialog.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'playwright-e2e-upload.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(sampleReport), 'utf8'),
    });

    await expect(dialog.getByText('Выбран файл: playwright-e2e-upload.json')).toBeVisible();
    const titleInput = dialog.locator('input[type="text"]').first();
    await titleInput.fill('E2E Browser Upload');

    await dialog.getByRole('button', { name: 'Загрузить отчёт' }).click();
    await expect(dialog.getByText(/Отчёт загружен/)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('E2E Browser Upload').first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('supports guided Push wizard: localhost warning, 1-click token, uploader mode, and test run', async ({
    page,
  }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/automation`);
    await page.getByRole('button', { name: 'Подключить / Загрузить CI' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Авто-отправка из CI' }).click();

    // Localhost warning visible
    await expect(dialog.getByText(/открыт на localhost/)).toBeVisible();

    // Create token in 1 click
    await dialog.getByRole('button', { name: 'Создать токен в 1 клик' }).click();
    await expect(dialog.locator('code', { hasText: /^tf_/ })).toBeVisible();

    // Switch snippet mode to uploader.mjs
    await dialog.getByRole('button', { name: /uploader\.mjs/ }).click();
    await expect(dialog.locator('pre')).toContainText('/api/v1/automation/uploader.mjs');

    // Send test run
    await dialog.getByRole('button', { name: 'Отправить тестовый прогон' }).click();
    await expect(dialog.getByText('Тестовый прогон отправлен!')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText(/Smoke Verification/).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('renders GitHub Actions Pull Sync tab cleanly without layout overflow', async ({ page }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/automation`);
    await page.getByRole('button', { name: 'Подключить / Загрузить CI' }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Из GitHub Actions' }).click();

    await expect(dialog.getByPlaceholder('Feduleeff/Testfed')).toBeVisible();
    await expect(dialog.getByPlaceholder('playwright-report')).toHaveValue('playwright-report');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
    expect(errors).toEqual([]);
  });

  test('uploads JUnit XML report directly in browser', async ({ page }) => {
    const { projectId } = readSeed();
    const errors = await prepareRuPage(page);

    await page.goto(`/projects/${projectId}/automation`);
    await page.getByRole('button', { name: 'Подключить / Загрузить CI' }).click();

    const junitXml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="pytest" tests="2" failures="0">
  <testcase classname="tests.auth" name="[VIS-1] JUnit Login OK" time="0.42" />
  <testcase classname="tests.cart" name="Cart total calculation" time="0.18" />
</testsuite>`;

    const dialog = page.getByRole('dialog');
    const fileInput = dialog.locator('input[type="file"]');
    await fileInput.setInputFiles({
      name: 'pytest-junit.xml',
      mimeType: 'application/xml',
      buffer: Buffer.from(junitXml, 'utf8'),
    });

    await expect(dialog.getByText('Выбран файл: pytest-junit.xml')).toBeVisible();
    await dialog.getByRole('button', { name: 'Загрузить отчёт' }).click();
    await expect(dialog.getByText(/Отчёт загружен/)).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByText('pytest-junit').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
