import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '../src/api';
import {
  DICT,
  formatAutomation,
  formatItemStatus,
  formatPriority,
  formatRole,
} from '../src/i18n';
import { SAMPLE_CSV } from '../src/sampleCsv';
import { can } from '../src/types';

describe('Web Core: i18n parity, RBAC matrix, and API error formatting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps RU and EN translation keys in exact parity without duplicate + + labels', () => {
    const ruKeys = Object.keys(DICT.ru).sort();
    const enKeys = Object.keys(DICT.en).sort();
    expect(ruKeys).toEqual(enKeys);

    for (const [k, val] of Object.entries(DICT.ru)) {
      expect(val.trim().length, `Empty RU translation for ${k}`).toBeGreaterThan(0);
      expect(val.includes('+ +'), `Duplicate "+ +" in RU key ${k}`).toBe(false);
    }
    for (const [k, val] of Object.entries(DICT.en)) {
      expect(val.trim().length, `Empty EN translation for ${k}`).toBeGreaterThan(0);
      expect(val.includes('+ +'), `Duplicate "+ +" in EN key ${k}`).toBe(false);
    }
    expect(DICT.ru.addStep.startsWith('+')).toBe(false);
    expect(DICT.ru.addChecklistItem.startsWith('+')).toBe(false);
    expect(DICT.en.addStep.startsWith('+')).toBe(false);
    expect(DICT.en.addChecklistItem.startsWith('+')).toBe(false);
  });

  it('enforces client-side RBAC helper can() consistently across all roles', () => {
    expect(can('admin', 'users.manage')).toBe(true);
    expect(can('admin', 'integrations.manage')).toBe(true);

    expect(can('lead', 'users.manage')).toBe(false);
    expect(can('lead', 'projects.manage')).toBe(true);
    expect(can('lead', 'projects.edit')).toBe(true);
    expect(can('lead', 'projects.delete')).toBe(true);
    expect(can('lead', 'integrations.manage')).toBe(true);
    expect(can('lead', 'items.purge')).toBe(true);
    expect(can('lead', 'runs.manage')).toBe(true);

    expect(can('tester', 'projects.manage')).toBe(false);
    expect(can('tester', 'projects.edit')).toBe(false);
    expect(can('tester', 'projects.delete')).toBe(false);
    expect(can('tester', 'integrations.manage')).toBe(false);
    expect(can('tester', 'items.purge')).toBe(false);
    expect(can('tester', 'items.write')).toBe(true);
    expect(can('tester', 'runs.write')).toBe(true);
    expect(can('tester', 'runs.manage')).toBe(false);

    expect(can('viewer', 'items.write')).toBe(false);
    expect(can('viewer', 'runs.write')).toBe(false);
    expect(can('viewer', 'items.read')).toBe(true);
    expect(can(undefined, 'items.read')).toBe(false);
  });

  it('formats Zod validation fieldErrors cleanly into ApiError messages', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: 'Validation error',
            details: {
              fieldErrors: {
                baseUrl: ['Invalid url'],
              },
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(
      api.createIntegration('proj-1', {
        provider: 'youtrack',
        name: 'YT',
        baseUrl: 'bad-url',
        authType: 'bearer',
        credentials: 'tok',
        defaultProjectKey: 'APP',
      }),
    ).rejects.toThrowError(
      new ApiError(400, 'Validation error (baseUrl: Invalid url)', {
        baseUrl: ['Invalid url'],
      }),
    );
  });

  it('localizes priorities, statuses, automation, and roles in RU and EN', () => {
    expect(formatPriority('ru', 'critical')).toBe('Критический');
    expect(formatPriority('en', 'critical')).toBe('Critical');
    expect(formatItemStatus('ru', 'active')).toBe('Активен');
    expect(formatItemStatus('en', 'draft')).toBe('Draft');
    expect(formatAutomation('ru', 'automated')).toBe('Автотест');
    expect(formatAutomation('en', 'manual')).toBe('Manual');
    expect(formatRole('ru', 'lead')).toBe('QA-лид');
    expect(formatRole('en', 'tester')).toBe('Tester');
  });

  it('provides a valid SAMPLE_CSV containing both a case and a checklist', () => {
    expect(SAMPLE_CSV).toContain(',case,');
    expect(SAMPLE_CSV).toContain(',checklist,');
    expect(SAMPLE_CSV.split('\n').length).toBeGreaterThanOrEqual(5);
  });
});
