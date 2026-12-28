/**
 * @fileoverview GTFS Realtime alert discovery through the shared request budget.
 * @module tests/tools/list-alerts.tool.test
 */
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import protobuf from 'protobufjs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listAgencies } from '@/mcp-server/tools/definitions/list-agencies.tool.js';
import { listAlerts } from '@/mcp-server/tools/definitions/list-alerts.tool.js';
import {
  disposeOneBusAwayService,
  getOneBusAwayService,
  initOneBusAwayService,
} from '@/services/onebusaway/onebusaway-service.js';
import { contentText, expectContentParity } from './format-parity.helper.js';

/**
 * protoc --encode=transit_realtime.FeedMessage gtfs-realtime.proto
 * A reduced Puget Sound 1_98309 selector with synthetic collision controls,
 * split selectors, a future trip, zero direction and translated markup.
 */
const feed =
  'CgcKAzIuMBhkEqgBCgcxXzk4MzA5KpwBCgIIZCoeCgI0MBIGMTAyNzM0GAAiBQoDYV9iKgU2ODAwMTAAKhUKATESB1NORFJfVEwqB1NfS0VfU0IqCxICNzcqBTY4MDAxQiUKIwohaHR0cHM6Ly9leGFtcGxlLm9yZy9hXyhiKT94PTEmeT0yUisKDAoGRnJlbmNoEgJmcgobChJCYXkgKkEqDQojIENoYW5nZXMSBWVuLVVTEiYKBTFfMDAxKh0KAghuKhcKAjQwIgoqBjEwMjczNDABKgU2ODAwMRIdCgUxXzAwMCoUKhIKATESBjEwMjczNCoFNjgwMDESIAoFMV81MDAqFyoMCgI0MBIGMTAyNzM0KgcqBTY4MDAx';
const upstream = vi.fn<(url: URL, init: RequestInit) => Promise<Response>>();
const query = { agencyId: '1', routeId: '40_102734', stopId: '1_68001' };

beforeEach(() => {
  upstream.mockReset().mockImplementation(async () => new Response(Buffer.from(feed, 'base64')));
  vi.stubGlobal('fetch', upstream);
  initOneBusAwayService({
    baseUrl: 'https://example.org/transit',
    apiKey: 'dummy+token',
    rateLimitRequests: 20,
    rateLimitWindowMs: 60000,
    rateLimitMaxWaitMs: 100,
  });
});

afterEach(() => {
  disposeOneBusAwayService();
  vi.unstubAllGlobals();
});

it('matches selectors before paging by ID and keeps the entire matching alert', async () => {
  const page = (offset: number) => runToolContract(listAlerts, { ...query, limit: 1, offset });
  const first = await page(0);
  expect(first.structuredContent).toMatchObject({
    alerts: [{ id: '1_001', active: false, affects: [{ routeId: '40_102734', directionId: 1 }] }],
    total: 2,
    nextOffset: 1,
    agencyId: '1',
    count: 1,
  });
  expectContentParity(first.content, first.structuredContent);
  const last = await page(1);
  expect(last.structuredContent).toMatchObject({
    currentTime: 100000,
    timezone: 'UTC',
    total: 2,
    alerts: [
      {
        id: '1_98309',
        active: true,
        summary: 'Bay *A*\r\n# Changes',
        url: 'https://example.org/a_(b)?x=1&y=2',
        affects: [
          {
            agencyId: '40',
            routeId: '40_102734',
            localRouteId: '102734',
            directionId: 0,
            routeType: 0,
            tripId: 'a_b',
            stopId: '1_68001',
            localStopId: '68001',
          },
          { routeId: '1_SNDR_TL', stopId: '1_S_KE_SB' },
          { localRouteId: '77', stopId: '1_68001' },
        ],
      },
    ],
  });
  expect(last.structuredContent).not.toHaveProperty('nextOffset');
  expect(last.structuredContent).not.toHaveProperty('alerts.0.affects.2.routeId');
  expectContentParity(last.content, last.structuredContent);
  const past = await page(3);
  expect(past.structuredContent).toMatchObject({
    total: 2,
    alerts: [],
    notice: expect.stringContaining('past the last match'),
  });
  expectContentParity(past.content, past.structuredContent);
  expect(upstream).toHaveBeenCalledTimes(3);
});

it.each([
  ['40_102734', '40_68001', 0],
  ['40_102734', '1_S_KE_SB', 0],
  ['1_77', '1_68001', 0],
  ['1_102734', '1_68001', 1],
  ['1_SNDR_TL', '1_S_KE_SB', 1],
  ['40_102734', '', 3],
  [' ', '1_68001', 4],
  ['', '', 4],
])('uses exact, jointly scoped route %s and stop %s', async (routeId, stopId, total) => {
  const result = await runToolContract(listAlerts, { agencyId: '1', routeId, stopId });
  expect(result.structuredContent).toMatchObject({ total });
  if (!total) expect(contentText(result.content)).toContain('No matching selectors');
  expectContentParity(result.content, result.structuredContent);
});

it('keeps default and clamped pages within the same 501-alert snapshot', async () => {
  // FeedMessage.header (1) with version (1), then entities (2) with ID (1) and alert (5).
  const message = protobuf.Writer.create().uint32(10).fork().uint32(10).string('2.0').ldelim();
  for (let i = 500; i >= 0; i--) {
    message
      .uint32(18)
      .fork()
      .uint32(10)
      .string(String(i).padStart(3, '0'))
      .uint32(42)
      .uint32(0)
      .ldelim();
  }
  const snapshot = Buffer.from(message.finish());
  upstream.mockImplementation(async () => new Response(snapshot));
  const first = await runToolContract(listAlerts, { agencyId: '1' });
  expect(first.structuredContent).toMatchObject({ total: 501, count: 100, nextOffset: 100 });
  expect(contentText(first.content)).toContain('## 099');
  const capped = await runToolContract(listAlerts, { agencyId: '1', limit: 501 });
  expect(capped.structuredContent).toMatchObject({ total: 501, count: 500, nextOffset: 500 });
  expect(contentText(capped.content)).toContain('## 499');
  expect(contentText(capped.content)).not.toContain('## 500');
});

it('distinguishes an empty feed from no matches and combines cap guidance', async () => {
  upstream.mockResolvedValueOnce(new Response(Buffer.from('CgUKAzIuMA==', 'base64')));
  const result = await runToolContract(listAlerts, { ...query, agencyId: 'A + B', limit: 501 });
  expect(result.structuredContent).toMatchObject({
    currentTime: null,
    total: 0,
    alerts: [],
    notice: expect.stringMatching(/501 to 500.*onebusaway_list_agencies/),
  });
  expect(contentText(result.content)).toContain('unknown');
  expectContentParity(result.content, result.structuredContent);
  const call = upstream.mock.calls[0]!;
  expect(call[0].href).toBe(
    'https://example.org/transit/api/gtfs_realtime/alerts-for-agency/A%20%2B%20B.pb?key=dummy%2Btoken',
  );
  expect(call[1].redirect).toBe('error');
});

it.each([{ agencyId: '../1' }, { limit: 0 }, { limit: 1.5 }, { offset: -1 }])(
  'rejects invalid input %j before dispatch',
  async (invalid) => {
    expect(listAlerts.input.safeParse({ ...query, ...invalid }).success).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  },
);

it.each([
  [404, 'alert_feed_unsupported', false],
  [403, 'alert_feed_unavailable', false],
  [503, 'alert_feed_unavailable', true],
  [200, 'alert_feed_malformed', false],
  [429, 'rate_limited', true],
] as const)('maps HTTP %i without echoing credentials', async (status, reason, retryable) => {
  upstream.mockResolvedValueOnce(new Response('dummy+token', { status }));
  const result = await runToolContract(listAlerts, query);
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason, retryable, recovery: { hint: expect.any(String) } } },
  });
  expect(contentText(result.content)).toContain(reason);
  expect(JSON.stringify(result)).not.toContain('dummy');
  if (status === 429) {
    const queued = await runToolContract(listAgencies, {});
    expect(queued.structuredContent).toMatchObject({ error: { data: { reason: 'rate_limited' } } });
    expect(upstream).toHaveBeenCalledTimes(1);
  }
});

it('reports incremental exports as unsupported', async () => {
  upstream.mockResolvedValueOnce(new Response(Buffer.from('CgcKAzIuMBAB', 'base64')));
  const result = await runToolContract(listAlerts, query);
  expect(contentText(result.content)).toContain('alert_feed_unsupported');
});

it('drops transport credentials and propagates cancellation through a dispatched fetch', async () => {
  upstream.mockRejectedValueOnce(new TypeError('dummy+token'));
  const result = await runToolContract(listAlerts, query);
  expect(contentText(result.content)).toContain('alert_feed_unavailable');
  expect(JSON.stringify(result)).not.toContain('dummy');
  const controller = new AbortController();
  upstream.mockImplementationOnce(async (_url, init) => {
    controller.abort();
    init.signal?.throwIfAborted();
    throw new Error('Expected cancellation');
  });
  const ctx = createMockContext({ signal: controller.signal });
  await expect(getOneBusAwayService().listAlerts('1', ctx)).rejects.toMatchObject({
    name: 'AbortError',
  });
});
