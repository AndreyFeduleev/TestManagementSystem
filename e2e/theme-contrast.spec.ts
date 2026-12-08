import fs from 'node:fs';
import { expect, test } from '@playwright/test';

const SEED_PATH = '/tmp/testfed-visual-e2e/seed.json';

function readSeed(): { projectId: string; runId: string } {
  const raw = fs.readFileSync(SEED_PATH, 'utf8');
  return JSON.parse(raw) as { projectId: string; runId: string };
}

const MODES = ['light', 'dark'] as const;
const PALETTES = ['blue', 'slate', 'lavender', 'aqua'] as const;

test.describe('Theme & Palette WCAG AA Contrast Audit (8 combinations)', () => {
  test('verifies WCAG AA contrast on tokens, primary buttons, and active nav across all 8 themes', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const { runId } = readSeed();

    await page.addInitScript(() => {
      window.localStorage.setItem('testfed_lang', 'ru');
    });
    await page.goto('/projects');
    await expect(page.getByRole('button', { name: 'Новый проект' })).toBeVisible();

    for (const mode of MODES) {
      for (const palette of PALETTES) {
        await page.evaluate(
          ({ m, p }) => {
            window.localStorage.setItem('testfed_theme', m);
            window.localStorage.setItem('testfed_palette', p);
          },
          { m: mode, p: palette },
        );

        await page.goto('/projects');
        await expect(page.getByRole('button', { name: 'Новый проект' })).toBeVisible();

        const auditProjects = await page.evaluate(() => {
          type Rgba = { r: number; g: number; b: number; a: number };

          function parseColor(raw: string): Rgba {
            const probe = document.createElement('div');
            probe.style.color = raw;
            document.body.appendChild(probe);
            const cs = getComputedStyle(probe).color;
            probe.remove();
            const m = cs.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
            if (!m) throw new Error(`Cannot parse color: ${raw} -> ${cs}`);
            return {
              r: Number(m[1]),
              g: Number(m[2]),
              b: Number(m[3]),
              a: m[4] !== undefined ? Number(m[4]) : 1,
            };
          }

          function composite(fg: Rgba, bg: Rgba): Rgba {
            const a = fg.a;
            return {
              r: fg.r * a + bg.r * (1 - a),
              g: fg.g * a + bg.g * (1 - a),
              b: fg.b * a + bg.b * (1 - a),
              a: 1,
            };
          }

          function luminance(c: Rgba): number {
            const ch = [c.r, c.g, c.b].map((v) => {
              const s = v / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
          }

          function contrast(fg: Rgba, bg: Rgba): number {
            const l1 = luminance(fg);
            const l2 = luminance(bg);
            const lighter = Math.max(l1, l2);
            const darker = Math.min(l1, l2);
            return (lighter + 0.05) / (darker + 0.05);
          }

          const rootStyle = getComputedStyle(document.documentElement);
          const canvas = parseColor(rootStyle.getPropertyValue('--surface-canvas'));
          const cardRaw = parseColor(rootStyle.getPropertyValue('--surface-card'));
          const card = composite(cardRaw, canvas);
          const textPrimary = parseColor(rootStyle.getPropertyValue('--text-primary'));
          const textSecondary = parseColor(rootStyle.getPropertyValue('--text-secondary'));
          const accent = parseColor(rootStyle.getPropertyValue('--accent'));
          const accentText = parseColor(rootStyle.getPropertyValue('--accent-text'));
          const accentTintRaw = parseColor(rootStyle.getPropertyValue('--accent-tint'));
          const accentTintOnCard = composite(accentTintRaw, card);
          const white: Rgba = { r: 255, g: 255, b: 255, a: 1 };

          // Check actual rendered primary CTA button and active nav item
          const newProjBtn = Array.from(document.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Новый проект'),
          );
          const btnCs = newProjBtn ? getComputedStyle(newProjBtn) : null;
          const btnContrast = btnCs
            ? contrast(parseColor(btnCs.color), composite(parseColor(btnCs.backgroundColor), canvas))
            : 0;

          const activeNav = Array.from(document.querySelectorAll('nav button')).find((b) =>
            b.textContent?.includes('Проекты'),
          );
          const navCs = activeNav ? getComputedStyle(activeNav) : null;
          const navContrast = navCs
            ? contrast(parseColor(navCs.color), composite(parseColor(navCs.backgroundColor), canvas))
            : 0;

          return {
            primaryOnCanvas: Number(contrast(textPrimary, canvas).toFixed(2)),
            primaryOnCard: Number(contrast(textPrimary, card).toFixed(2)),
            secondaryOnCanvas: Number(contrast(textSecondary, canvas).toFixed(2)),
            secondaryOnCard: Number(contrast(textSecondary, card).toFixed(2)),
            whiteOnAccent: Number(contrast(white, accent).toFixed(2)),
            accentTextOnCard: Number(contrast(accentText, card).toFixed(2)),
            accentTextOnTint: Number(contrast(accentText, accentTintOnCard).toFixed(2)),
            renderedBtnContrast: Number(btnContrast.toFixed(2)),
            renderedNavContrast: Number(navContrast.toFixed(2)),
          };
        });

        const label = `${mode}/${palette}`;
        expect(auditProjects.primaryOnCanvas, `${label} primaryOnCanvas`).toBeGreaterThanOrEqual(7.0);
        expect(auditProjects.primaryOnCard, `${label} primaryOnCard`).toBeGreaterThanOrEqual(7.0);
        expect(auditProjects.secondaryOnCanvas, `${label} secondaryOnCanvas`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.secondaryOnCard, `${label} secondaryOnCard`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.whiteOnAccent, `${label} whiteOnAccent`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.accentTextOnCard, `${label} accentTextOnCard`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.accentTextOnTint, `${label} accentTextOnTint`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.renderedBtnContrast, `${label} renderedBtnContrast`).toBeGreaterThanOrEqual(4.5);
        expect(auditProjects.renderedNavContrast, `${label} renderedNavContrast`).toBeGreaterThanOrEqual(4.5);

        // Also smoke-check Runner page renders cleanly in this theme
        await page.goto(`/runs/${runId}`);
        await expect(page.locator('h1')).toBeVisible();
      }
    }
  });
});
