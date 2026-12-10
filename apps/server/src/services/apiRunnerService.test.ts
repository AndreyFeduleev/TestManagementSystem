import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeApiCheck, resolveTargetUrl } from './apiRunnerService.js';

describe('apiRunnerService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves relative paths against environment baseUrl', () => {
    expect(resolveTargetUrl('/api/v1/health', 'https://staging.example.com/', '')).toBe(
      'https://staging.example.com/api/v1/health',
    );
  });

  it('blocks private/SSRF hosts when INTEGRATION_ALLOWED_HOSTS is empty', () => {
    expect(() => resolveTargetUrl('http://127.0.0.1:3000/health', null, '')).toThrow(
      /SSRF protection/,
    );
    expect(() => resolveTargetUrl('http://169.254.169.254/latest/meta-data', null, '')).toThrow(
      /SSRF protection/,
    );
  });

  it('allows hosts explicitly listed in INTEGRATION_ALLOWED_HOSTS', () => {
    expect(resolveTargetUrl('/health', 'http://localhost:8080', 'localhost:8080')).toBe(
      'http://localhost:8080/health',
    );
  });

  it('returns passed when status and body match', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );

    const res = await executeApiCheck(
      {
        itemId: 'item-1',
        method: 'GET',
        pathOrUrl: '/health',
        headers: {},
        body: null,
        expectedStatus: 200,
        expectedBodyContains: '"ok":true',
        timeoutMs: 5000,
      },
      'https://api.example.com',
      { Authorization: 'Bearer secret' },
      '',
    );

    expect(res.status).toBe('passed');
    expect(res.statusCode).toBe(200);
  });

  it('returns failed when status code mismatches', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Internal Error', { status: 500 }),
    );

    const res = await executeApiCheck(
      {
        itemId: 'item-2',
        method: 'GET',
        pathOrUrl: '/health',
        headers: {},
        body: null,
        expectedStatus: 200,
        expectedBodyContains: null,
        timeoutMs: 5000,
      },
      'https://api.example.com',
      {},
      '',
    );

    expect(res.status).toBe('failed');
    expect(res.statusCode).toBe(500);
    expect(res.message).toContain('expected 200');
  });
});
