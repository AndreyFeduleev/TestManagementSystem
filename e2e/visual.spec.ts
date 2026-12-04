import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const SEED_PATH = '/tmp/testfed-visual-e2e/seed.json';

function readSeed(): { projectId: string; runId: string } {
  const raw = fs.readFileSync(SEED_PATH, 'utf8');
  return JSON.parse(raw) as { projectId: string; runId: string };
}

async function preparePage(page: Page, theme: 'light' | 'dark'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`);
  });

  await page.addInitScript((selectedTheme) => {
    window.localStorage.setItem('testfed_lang', 'ru');
    window.localStorage.setItem('testfed_theme', selectedTheme);
  }, theme);

  return errors;
}

async function assertLayoutAndSnapshot(
  page: Page,
  name: string,
  theme: 'light' | 'dark',
  options: { fullPage?: boolean } = { fullPage: true },
) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => {
    await document.fonts.ready;

    // Mask dynamic wall-clock timestamps so snapshots stay deterministic across runs
    const ruDateTimeRe = /\b\d{2}\.\d{2}\.\d{4}(?:,?\s+\d{2}:\d{2}(?::\d{2})?)?\b/g;
    const isoDateTimeRe = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (node.textContent) {
        const next = node.textContent
          .replace(ruDateTimeRe, '04.12.2026, 12:00:00')
          .replace(isoDateTimeRe, '2026-12-04T12:00:00Z');
        if (next !== node.textContent) {
          node.textContent = next;
        }
      }
    }
  });

  const layout = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    isDark: document.documentElement.classList.contains('dark'),
  }));

  expect(layout.isDark).toBe(theme === 'dark');
  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth);

  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: options.fullPage ?? true,
  });
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Visual Baselines (${theme})`, () => {
    test(`projects-${theme}`, async ({ page }) => {
      const errors = await preparePage(page, theme);
      await page.goto('/projects');
      await expect(page.getByText('Visual QA Suite')).toBeVisible();
      await assertLayoutAndSnapshot(page, `projects-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`repository-${theme}`, async ({ page }) => {
      const { projectId } = readSeed();
      const errors = await preparePage(page, theme);
      await page.goto(`/projects/${projectId}/repository`);
      await expect(page.getByText('VIS-1')).toBeVisible();
      await assertLayoutAndSnapshot(page, `repository-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`runs-${theme}`, async ({ page }) => {
      const { projectId } = readSeed();
      const errors = await preparePage(page, theme);
      await page.goto(`/projects/${projectId}/runs`);
      await expect(page.getByText('Release 2.0 Regression')).toBeVisible();
      await assertLayoutAndSnapshot(page, `runs-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`runner-${theme}`, async ({ page }, testInfo) => {
      const { runId } = readSeed();
      const errors = await preparePage(page, theme);
      await page.goto(`/runs/${runId}`);
      if (testInfo.project.name === 'mobile') {
        await page.getByRole('button', { name: /Список/ }).click();
      }
      await page.getByRole('button', { name: /VIS-1/ }).click();
      await expect(page.getByText('Последний авто-прогон (CI)')).toBeVisible();
      await assertLayoutAndSnapshot(page, `runner-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`automation-${theme}`, async ({ page }) => {
      const { projectId } = readSeed();
      const errors = await preparePage(page, theme);
      await page.goto(`/projects/${projectId}/automation`);
      await expect(page.getByText('Playwright (main) #77').first()).toBeVisible();
      await assertLayoutAndSnapshot(page, `automation-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`dashboard-${theme}`, async ({ page }) => {
      const { projectId } = readSeed();
      const errors = await preparePage(page, theme);
      await page.goto(`/projects/${projectId}/dashboard`);
      await expect(page.getByText('Покрытие авто-тестами')).toBeVisible();
      await assertLayoutAndSnapshot(page, `dashboard-${theme}`, theme);
      expect(errors).toEqual([]);
    });

    test(`settings-${theme}`, async ({ page }, testInfo) => {
      const errors = await preparePage(page, theme);
      await page.goto('/settings');
      await expect(page.getByText('Playwright Visual CI')).toBeVisible();
      await assertLayoutAndSnapshot(page, `settings-${theme}`, theme, {
        fullPage: testInfo.project.name !== 'mobile',
      });
      expect(errors).toEqual([]);
    });
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`editor-priority-dropdown-${theme}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'Desktop modal dropdown check');
    const { projectId } = readSeed();
    const errors = await preparePage(page, theme);
    await page.goto(`/projects/${projectId}/repository`);
    await expect(page.getByText('VIS-1')).toBeVisible();

    await page.getByRole('button', { name: '+ Тест-кейс' }).click();
    const priorityTrigger = page.locator('.fixed').getByRole('combobox').filter({ hasText: 'Средний' });
    await expect(priorityTrigger).toBeVisible();

    // Open Priority dropdown inside the editor modal
    await priorityTrigger.click();
    await expect(page.getByRole('option', { name: 'Критический' })).toBeVisible();

    await assertLayoutAndSnapshot(page, `editor-priority-dropdown-${theme}`, theme, {
      fullPage: false,
    });
    expect(errors).toEqual([]);
  });
}
