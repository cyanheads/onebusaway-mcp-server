/**
 * @fileoverview Count real SDK requests at the HTTP boundary of the shared pacer.
 * @module tests/services/onebusaway/pending-reads.test
 */

import { createServer } from 'node:http';
import { JsonRpcErrorCode, requestCancelled } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { routeResource } from '@/mcp-server/resources/definitions/route.resource.js';
import { stopResource } from '@/mcp-server/resources/definitions/stop.resource.js';
import { getRoute } from '@/mcp-server/tools/definitions/get-route.tool.js';
import { getScheduleForRoute } from '@/mcp-server/tools/definitions/get-schedule-for-route.tool.js';
import { getStop } from '@/mcp-server/tools/definitions/get-stop.tool.js';
import { listAgencies } from '@/mcp-server/tools/definitions/list-agencies.tool.js';
import { searchRoutes } from '@/mcp-server/tools/definitions/search-routes.tool.js';
import { searchStops } from '@/mcp-server/tools/definitions/search-stops.tool.js';
import {
  disposeOneBusAwayService,
  getOneBusAwayService,
  initOneBusAwayService,
} from '@/services/onebusaway/onebusaway-service.js';

const requests: URL[] = [];
let status: number;
let payload: unknown;
let onRequest: (() => void | Promise<void>) | undefined;
const upstream = createServer(async (req, res) => {
  requests.push(new URL(req.url!, 'http://localhost'));
  await onRequest?.();
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
});

beforeAll(async () => {
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
});
afterAll(async () => {
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

function setup(rateLimitRequests = 50, rateLimitMaxWaitMs = 100) {
  const address = upstream.address();
  if (!address || typeof address === 'string') throw new Error('Missing loopback address');
  initOneBusAwayService({
    baseUrl: `http://127.0.0.1:${address.port}`,
    apiKey: 'TEST',
    rateLimitRequests,
    rateLimitWindowMs: 1000,
    rateLimitMaxWaitMs,
  });
  return getOneBusAwayService();
}

beforeEach(() => {
  requests.length = 0;
  status = 200;
  payload = { data: { list: [], references: { agencies: [] } } };
});
afterEach(() => {
  onRequest = undefined;
  disposeOneBusAwayService();
  vi.useRealTimers();
});

it('fetches again after settlement and keeps real-time reads independent', async () => {
  const service = setup();
  const ctx = createMockContext();
  await service.listAgencies(ctx);
  await service.listAgencies(ctx);
  expect(requests).toHaveLength(2);
  status = 404;
  for (const read of [
    () => service.getArrivals({ stopId: '1' }, ctx),
    () => service.getStopContext({ stopId: '1' }, ctx),
    () => service.getTrip({ tripId: '1' }, ctx),
    () => service.getVehicles({ agencyId: '1' }, ctx),
    () => service.getAlert('1', ctx),
  ]) {
    requests.length = 0;
    const results = await Promise.allSettled([read(), read()]);
    expect(results).toMatchObject([{ status: 'rejected' }, { status: 'rejected' }]);
    expect(requests).toHaveLength(2);
  }
});

it('spends one slot on concurrent agency calls and charges the next call again', async () => {
  vi.useFakeTimers();
  setup(1);
  const read = () => runToolContract(listAgencies, {});
  for (const result of await Promise.all([read(), read()])) {
    expect(result.structuredContent).toMatchObject({ agencies: [], limitExceeded: false });
    expect(result.content).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('No agencies found') }),
    );
  }
  expect((await read()).structuredContent).toMatchObject({
    error: { data: { reason: 'rate_limited', retryAfter: 1 } },
  });
  expect(requests).toHaveLength(1);
});

it('shares stop and route reads across tools and resources, separating operations and IDs', async () => {
  const service = setup();
  const ctx = createMockContext();
  const entry = { id: '1_1', name: 'Union', routeIds: ['1_2'], lat: 47, lon: -122 };
  payload = { data: { entry } };
  const [tool, resource, other] = await Promise.all([
    runToolContract(getStop, { stopId: '1_1' }),
    stopResource.handler({ stopId: '1_1' }, ctx),
    service.getStop('1_1', ctx),
    service.getStop('1_2', ctx),
  ]);
  expect(tool.structuredContent).toMatchObject({ name: 'Union' });
  expect(resource).toMatchObject({ name: 'Union' });
  other.routeIds.push('extra');
  expect(resource).toMatchObject({ routeIds: ['1_2'] });
  expect(requests.map((r) => r.pathname).sort()).toEqual([
    '/api/where/stop/1_1.json',
    '/api/where/stop/1_2.json',
  ]);
  await expect(service.getStop('../invalid', ctx)).rejects.toMatchObject({
    code: JsonRpcErrorCode.ValidationError,
  });
  payload = {
    data: {
      entry: { id: '1_1', agencyId: '1', shortName: '44', type: 3 },
      references: { agencies: [] },
    },
  };
  const [route, metadata] = await Promise.all([
    runToolContract(getRoute, { routeId: '1_1' }),
    routeResource.handler({ routeId: '1_1' }, ctx),
  ]);
  expect(route.structuredContent).toMatchObject({ shortName: '44' });
  expect(metadata).toMatchObject({ shortName: '44' });
  expect(requests).toHaveLength(3);
});

it('keys each discovery request by the fields actually sent to the SDK', async () => {
  const service = setup();
  const ctx = createMockContext();
  const point = { lat: 47, lon: -122 };
  const read = () => [
    service.findStops(point, ctx),
    service.findStops({ ...point, query: '' }, ctx),
    service.findStops({ ...point, radius: 10 }, ctx),
    service.findStops({ ...point, query: 'x' }, ctx),
    service.findStops({ ...point, lon: -121 }, ctx),
    service.findRoutes(point, ctx),
    service.findRoutes({ ...point, latSpan: 1 }, ctx),
    service.findRoutes({ ...point, lonSpan: 1 }, ctx),
    service.listRoutesForAgency('1', ctx),
    service.listRoutesForAgency('2', ctx),
    service.searchRoutes({ query: 'x' }, ctx),
    service.searchRoutes({ query: 'X' }, ctx),
    service.searchRoutes({ query: 'X', maxCount: 10 }, ctx),
    service.searchStops({ query: 'x' }, ctx),
  ];
  await Promise.all([...read(), ...read()]);
  expect(requests).toHaveLength(13);
  expect(new Set(requests.map((r) => r.href)).size).toBe(13);
});

it('shares the clamped query but renders each caller’s own notice', async () => {
  setup();
  payload = { data: { list: [], limitExceeded: true } };
  const read = (maxCount: number) => runToolContract(searchStops, { query: 'x', maxCount });
  const [exact, clamped] = await Promise.all([read(3500), read(3501)]);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.searchParams.get('maxCount')).toBe('3500');
  expect(exact.structuredContent).toMatchObject({
    cap: 3500,
    notice: expect.not.stringContaining('reduced'),
  });
  expect(exact.content).not.toContainEqual(
    expect.objectContaining({ text: expect.stringContaining('reduced') }),
  );
  expect(clamped.structuredContent).toMatchObject({
    cap: 3500,
    notice: expect.stringContaining('3501 to 3500'),
  });
  expect(clamped.content).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining('3501 to 3500') }),
  );
});

it('shares an undated route schedule across local selections, leaving explicit dates distinct', async () => {
  setup();
  const routeId = '1_44';
  payload = {
    data: {
      entry: {
        routeId,
        scheduleDate: 1797235200000,
        stopTripGroupings: [
          {
            tripsWithStopTimes: [
              { tripId: 'a', stopTimes: [{ stopId: 's', arrivalTime: 45, departureTime: 60 }] },
              { tripId: 'b', stopTimes: [] },
            ],
          },
        ],
      },
    },
  };
  const [full, selected, miss] = await Promise.all([
    runToolContract(getScheduleForRoute, { routeId }),
    runToolContract(getScheduleForRoute, {
      routeId,
      date: '',
      tripId: 'a',
      includeStopTimes: true,
    }),
    runToolContract(getScheduleForRoute, { routeId, tripId: 'missing' }),
    runToolContract(getScheduleForRoute, { routeId, date: '2026-12-14' }),
    runToolContract(getScheduleForRoute, { routeId, date: '2026-12-15' }),
  ]);
  expect(requests.map((r) => r.searchParams.get('date')).sort()).toEqual([
    '2026-12-14',
    '2026-12-15',
    null,
  ]);
  expect(full.structuredContent).toMatchObject({
    trips: [{ tripId: 'a', stopCount: 1 }, { tripId: 'b' }],
  });
  expect(full.structuredContent).not.toHaveProperty('selection');
  expect(selected.structuredContent).toMatchObject({
    trips: [{ tripId: 'a', stops: [{ stopId: 's', departureTime: 60 }] }],
    selection: { total: 2, returned: 1 },
  });
  expect(selected.content).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining('returned: 1') }),
  );
  expect(miss.structuredContent).toMatchObject({
    trips: [],
    selection: { total: 2, returned: 0 },
    notice: expect.any(String),
  });
  expect(miss.content).toContainEqual(
    expect.objectContaining({ text: expect.stringContaining('returned: 0') }),
  );
});

it('keeps block and stop schedule counts local to each caller', async () => {
  const service = setup();
  const ctx = createMockContext();
  const trip = { tripId: 't', blockStopTimes: [], distanceAlongBlock: 0, accumulatedSlackTime: 0 };
  payload = {
    data: {
      entry: {
        id: 'b',
        configurations: [
          { activeServiceIds: ['wk'], inactiveServiceIds: ['we'], trips: [trip] },
          { activeServiceIds: ['we'], trips: [trip] },
        ],
      },
    },
  };
  const [block, miss] = await Promise.all([
    service.getBlock('b', ctx),
    service.getBlock('b', ctx, { tripId: 'missing' }),
  ]);
  expect(block.trips).toHaveLength(1);
  expect(miss.selection).toMatchObject({ total: 2, returned: 0 });
  expect(miss.activeServiceIds).not.toBe(block.activeServiceIds);
  expect(miss.inactiveServiceIds).not.toBe(block.inactiveServiceIds);
  expect(requests).toHaveLength(1);
  const direction = {
    tripHeadsign: 'Downtown',
    scheduleStopTimes: [{ departureTime: 123, tripId: 't' }],
  };
  payload = {
    data: {
      entry: {
        date: 123,
        stopRouteSchedules: [{ routeId: 'r', stopRouteDirectionSchedules: [direction] }],
      },
      references: { stops: [], routes: [] },
    },
  };
  const [all, filtered] = await Promise.all([
    service.getScheduleForStop({ stopId: 's' }, ctx),
    service.getScheduleForStop({ stopId: 's', routeId: 'other', date: '' }, ctx),
    service.getScheduleForStop({ stopId: 's', date: '2026-12-14' }, ctx),
  ]);
  expect(all.routes).toHaveLength(1);
  expect(filtered.routes).toEqual([]);
  expect(filtered.selection).toMatchObject({ total: 1, returned: 0 });
  expect(requests).toHaveLength(3);
});

it.each([200, 404])('shares empty searches over HTTP %i', async (code) => {
  const service = setup();
  status = code;
  payload = { code: 404, data: null };
  const ctx = createMockContext();
  const search = () =>
    Promise.all([
      service.searchRoutes({ query: 'x' }, ctx),
      service.searchStops({ query: 'x' }, ctx),
    ]);
  for (const pair of await Promise.all([search(), search()])) {
    expect(pair).toEqual([
      { routes: [], limitExceeded: false },
      { stops: [], limitExceeded: false },
    ]);
  }
  expect(requests).toHaveLength(2);
});

it.each([null, { data: null }, { code: 500 }])(
  'rejects searches without results or a 404 signal (%j)',
  async (response) => {
    setup();
    payload = response;
    for (const tool of [searchRoutes, searchStops]) {
      const read = () => runToolContract(tool, { query: 'Missing' });
      for (const result of await Promise.all([read(), read()])) {
        expect(result.structuredContent).toMatchObject({
          error: { code: JsonRpcErrorCode.ServiceUnavailable },
        });
        expect(result.content).toContainEqual(
          expect.objectContaining({ text: expect.stringContaining('returned no data') }),
        );
      }
    }
    expect(requests).toHaveLength(2);
  },
);

it('classifies a shared failure for both callers and drops the failed read', async () => {
  setup();
  status = 404;
  const read = () => runToolContract(getStop, { stopId: 's' });
  for (const result of await Promise.all([read(), read()])) {
    expect(result.structuredContent).toMatchObject({
      error: {
        data: {
          reason: 'stop_not_found',
          recovery: { hint: expect.stringContaining('onebusaway_find_stops') },
        },
      },
    });
    expect(result.content).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('onebusaway_find_stops') }),
    );
  }
  expect(requests).toHaveLength(1);
  status = 200;
  payload = { data: { entry: { id: 's', name: 'Union', lat: 47, lon: -122, routeIds: [] } } };
  expect((await read()).structuredContent).toMatchObject({ name: 'Union' });
  expect(requests).toHaveLength(2);
});

it('isolates retry guidance for callers sharing a failed read', async () => {
  const service = setup();
  status = 429;
  const read = () => service.listAgencies(createMockContext());
  const [first, second] = await Promise.allSettled([read(), read()]);
  if (first.status !== 'rejected' || second.status !== 'rejected') {
    throw new Error('Expected both calls to fail');
  }
  expect(requests).toHaveLength(1);
  first.reason.data.recovery.hint = 'Retry later';
  expect(second.reason.data).toMatchObject({
    reason: 'rate_limited',
    retryAfter: 5,
    recovery: {
      hint: 'Retry in 5s. A single upstream API key is shared across all callers, so the limit is a global budget — calls made sooner queue behind the same pause rather than reaching OneBusAway.',
    },
  });
});

it('charges a shared upstream 429 as one cooldown', async () => {
  vi.useFakeTimers();
  setup();
  status = 429;
  const read = () => runToolContract(listAgencies, {});
  for (const result of await Promise.all([read(), read()])) {
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'rate_limited', retryAfter: 5, retryable: true } },
    });
    expect(result.content).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('Retry in 5s') }),
    );
  }
  status = 200;
  expect((await read()).structuredContent).toMatchObject({
    error: { data: { reason: 'rate_limited', retryAfter: 5, queueDepth: 0 } },
  });
  expect(requests).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(5000);
  expect((await read()).structuredContent).toMatchObject({ agencies: [] });
  expect(requests).toHaveLength(2);
});

async function queueReads() {
  vi.useFakeTimers();
  const service = setup(1, 1500);
  await service.listAgencies(createMockContext());
  return (controller = new AbortController()) =>
    service.listAgencies(createMockContext({ signal: controller.signal }));
}

it('stops an unfinished route inventory when its dispatch deadline expires', async () => {
  const service = setup();
  payload = { data: { entry: { stopIds: [] } } };
  const deadline = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  onRequest = () => deadline.abort();
  try {
    await expect(service.getRouteStops('1_102615', createMockContext())).rejects.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
    });
    expect(requests).toHaveLength(1);
  } finally {
    timeout.mockRestore();
  }
});

it.each([0, 1])(
  'releases cancelled stop-group caller %i while the shared body is pending',
  async (index) => {
    const service = setup();
    payload = { data: { entry: { stopIds: [] } } };
    const controllers = [new AbortController(), new AbortController()];
    const reason = requestCancelled('No longer needed');
    const reached = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    const settled: number[] = [];
    onRequest = () => {
      controllers[index]!.abort(reason);
      reached.resolve();
      return resume.promise;
    };
    const calls = controllers.map((controller, i) =>
      service
        .getRouteStops('1_102615', createMockContext({ signal: controller.signal }))
        .finally(() => {
          settled.push(i);
        }),
    );
    const done = Promise.allSettled(calls);
    await reached.promise;
    await new Promise<void>((resolve) => setImmediate(resolve));
    const beforeResponse = [...settled];
    resume.resolve();
    const outcomes = await done;
    expect(beforeResponse).toEqual([index]);
    expect(outcomes[index]).toMatchObject({ status: 'rejected', reason });
    expect(outcomes[1 - index]).toMatchObject({
      status: 'fulfilled',
      value: { stopGroupings: [] },
    });
    expect(requests).toHaveLength(1);
  },
);

it('cancels the first queued caller independently and preserves a dispatched read', async () => {
  const read = await queueReads();
  const first = new AbortController();
  const second = new AbortController();
  const reason = requestCancelled('Caller cancelled');
  const cancelled = expect(read(first)).rejects.toBe(reason);
  const remaining = [read(second), read()];
  first.abort(reason);
  await cancelled;
  await expect(read(first)).rejects.toBe(reason);
  onRequest = () => second.abort(reason);
  await vi.advanceTimersByTimeAsync(1000);
  await expect(Promise.all(remaining)).resolves.toMatchObject([{ agencies: [] }, { agencies: [] }]);
  expect(requests).toHaveLength(2);
});

it('withdraws the last queued waiter synchronously without evicting its replacement on cleanup', async () => {
  const read = await queueReads();
  const a = new AbortController();
  const b = new AbortController();
  const cancelled = Promise.allSettled([read(a), read(b)]);
  a.abort();
  b.abort();
  const replacement = read();
  expect(await cancelled).toMatchObject([
    { reason: { name: 'AbortError' } },
    { reason: { name: 'AbortError' } },
  ]);
  await vi.advanceTimersByTimeAsync(0);
  const joined = read();
  await vi.advanceTimersByTimeAsync(1000);
  await expect(Promise.all([replacement, joined])).resolves.toMatchObject([
    { agencies: [] },
    { agencies: [] },
  ]);
  expect(requests).toHaveLength(2);
});

it('rejects every queued waiter on disposal and starts fresh on reinitialization', async () => {
  const read = await queueReads();
  const pending = Promise.allSettled([read(), read()]);
  disposeOneBusAwayService();
  for (const result of await pending) {
    expect(result).toMatchObject({
      status: 'rejected',
      reason: { code: JsonRpcErrorCode.RequestCancelled },
    });
  }
  expect(requests).toHaveLength(1);
  await setup().listAgencies(createMockContext());
  expect(requests).toHaveLength(2);
});
