import { expect, test } from '@playwright/test';

const VIEWPORTS = [
  { name: 'Galaxy S23 (360x800)', width: 360, height: 800 },
  { name: 'iPhone 14 (390x844)', width: 390, height: 844 },
  { name: 'Pixel 7 (412x915)', width: 412, height: 915 },
  { name: 'iPad Portrait (768x1024)', width: 768, height: 1024 },
  { name: 'iPad Air (820x1180)', width: 820, height: 1180 },
] as const;

test.describe('Mobile & Tablet Runner MVP + Color Palettes', () => {
  test('renders Runner cleanly without horizontal overflow across Galaxy, iPhone, Pixel, and iPad', async ({
    page,
    request,
  }) => {
    test.setTimeout(60_000);
    const uniqueKey = `MOB${Date.now().toString().slice(-4)}`;
    const projRes = await request.post('/api/v1/projects', {
      data: { key: uniqueKey, name: 'Mobile Runner Verification' },
    });
    expect(projRes.ok()).toBe(true);
    const { project } = (await projRes.json()) as { project: { id: string } };

    const checklistRes = await request.post(`/api/v1/projects/${project.id}/items`, {
      data: {
        kind: 'checklist',
        title: 'Мобильный чек-лист оплаты заказа и уведомлений',
        priority: 'high',
        checklistItems: [
          { section: 'Корзина', title: 'Проверить пересчёт итоговой суммы с промокодом на скидку 15%' },
          { section: 'Оплата', title: 'Оплата картой Visa/Mastercard проходит без зависаний' },
          { section: 'Уведомления', title: 'Пуш-уведомление и письмо приходят в течение 30 секунд' },
        ],
      },
    });
    expect(checklistRes.ok()).toBe(true);
    const { item: checklistItem } = (await checklistRes.json()) as { item: { id: string } };

    const caseRes = await request.post(`/api/v1/projects/${project.id}/items`, {
      data: {
        kind: 'case',
        title: 'Авторизация по одноразовому коду на телефоне',
        priority: 'medium',
        steps: [
          { action: 'Ввести номер телефона', expected: 'Отправлен SMS-код' },
          { action: 'Ввести 4-значный код', expected: 'Открыт профиль пользователя' },
        ],
      },
    });
    expect(caseRes.ok()).toBe(true);
    const { item: caseItem } = (await caseRes.json()) as { item: { id: string } };

    const runRes = await request.post(`/api/v1/projects/${project.id}/runs`, {
      data: {
        title: 'Релиз 2.4 — Мобильная проверка Runner MVP',
        itemIds: [checklistItem.id, caseItem.id],
      },
    });
    expect(runRes.ok()).toBe(true);
    const { run } = (await runRes.json()) as { run: { id: string } };

    await page.addInitScript(() => {
      window.localStorage.setItem('testfed_lang', 'ru');
      window.localStorage.setItem('testfed_theme', 'dark');
    });

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto(`/runs/${run.id}`);
      await expect(page.locator('h1', { hasText: 'Релиз 2.4' })).toBeVisible();

      // Check zero horizontal overflow on initial render
      const overflowInitial = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflowInitial.scrollWidth,
        `${vp.name} horizontal overflow on Runner`,
      ).toBeLessThanOrEqual(overflowInitial.innerWidth + 1);

      // Verify checklist row is visible and its status buttons are not clipped
      await expect(
        page.getByText('Проверить пересчёт итоговой суммы с промокодом на скидку 15%'),
      ).toBeVisible();
      const skipBtns = page.getByRole('button', { name: 'Пропуск' });
      await expect(skipBtns.first()).toBeVisible();
      const firstBox = await skipBtns.first().boundingBox();
      expect(firstBox, `${vp.name} checklist Пропуск button missing`).not.toBeNull();
      if (firstBox) {
        expect(
          firstBox.x + firstBox.width,
          `${vp.name} checklist Пропуск button clipped right`,
        ).toBeLessThanOrEqual(vp.width + 1);
      }

      await skipBtns.first().click();

      // Switch to test-case item via Next button
      await page.locator('button:visible', { hasText: 'Далее' }).first().click();
      await expect(page.getByText('Ввести номер телефона')).toBeVisible();
      const casePassBtn = page.getByRole('button', { name: 'Успешно' }).first();
      await expect(casePassBtn).toBeVisible();
      const casePassBox = await casePassBtn.boundingBox();
      if (casePassBox) {
        expect(
          casePassBox.x + casePassBox.width,
          `${vp.name} Успешно button clipped right`,
        ).toBeLessThanOrEqual(vp.width + 1);
      }

      const overflowAfter = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflowAfter.scrollWidth,
        `${vp.name} horizontal overflow on test case view`,
      ).toBeLessThanOrEqual(overflowAfter.innerWidth + 1);
    }

    // Verify Color Palette selector in header dropdown
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: 'Тема оформления' }).click();
    await page.getByRole('menuitem', { name: 'Шалфей' }).click();
    const paletteAfterSage = await page.evaluate(
      () => document.documentElement.dataset.palette,
    );
    expect(paletteAfterSage).toBe('sage');

    await page.getByRole('button', { name: 'Тема оформления' }).click();
    await page.getByRole('menuitem', { name: 'Графит' }).click();
    const paletteAfterGraphite = await page.evaluate(
      () => document.documentElement.dataset.palette,
    );
    expect(paletteAfterGraphite).toBe('graphite');
  });
});
