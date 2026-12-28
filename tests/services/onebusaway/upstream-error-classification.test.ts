/**
 * @fileoverview Upstream HTTP error classification through the real onebusaway-sdk
 *   and the real service. A loopback HTTP server stands in for OneBusAway, so the
 *   SDK's own status → error-class mapping and the service's `classifyError` both
 *   run exactly as in production; nothing leaves the machine.
 * @module tests/services/onebusaway/upstream-error-classification.test
 */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { routeResource } from '@/mcp-server/resources/definitions/route.resource.js';
import { stopResource } from '@/mcp-server/resources/definitions/stop.resource.js';
import { getArrivals } from '@/mcp-server/tools/definitions/get-arrivals.tool.js';
import { getScheduleForRoute } from '@/mcp-server/tools/definitions/get-schedule-for-route.tool.js';
import { getScheduleForStop } from '@/mcp-server/tools/definitions/get-schedule-for-stop.tool.js';
import { getTrip } from '@/mcp-server/tools/definitions/get-trip.tool.js';
import { invalidUpstreamRequest } from '@/services/onebusaway/invalid-upstream-request.js';
import {
  disposeOneBusAwayService,
  getOneBusAwayService,
  initOneBusAwayService,
} from '@/services/onebusaway/onebusaway-service.js';
import { contentText } from '../../tools/format-parity.helper.js';

/** Upstream bodies keyed by the status the loopback server answers with. */
const RESPONSES: Record<number, unknown> = {
  400: { fieldErrors: { minutesAfter: ['Invalid field value for field "minutesAfter".'] } },
  404: { code: 404, currentTime: 1790307416461, text: 'resource not found', version: 2 },
  429: { code: 429, text: 'rate limit exceeded' },
  500: { code: 500, text: 'internal error' },
};

/** Every request path carries the status to answer with as its last segment, e.g. `/…/400.json`. */
let upstream: Server;
let baseUrl: string;
let envelope: unknown;

beforeAll(async () => {
  upstream = createServer((req, res) => {
    const url = new URL(req.url ?? '', 'http://localhost');
    if (envelope !== undefined) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(envelope));
      return;
    }
    if (url.pathname.startsWith('/api/where/search/')) {
      res.writeHead(Number(url.searchParams.get('input')), { 'content-type': 'application/json' });
      res.end(JSON.stringify(RESPONSES[404]));
      return;
    }
    const status = Number(/\/(\d{3})\.json/.exec(req.url ?? '')?.[1]);
    if (url.searchParams.get('key') === 'Dummy+echo') {
      res.writeHead(status, { 'content-type': status === 502 ? 'text/html' : 'application/json' });
      res.end(
        status === 502
          ? `<p>${req.url}</p>`
          : JSON.stringify({
              message: req.url,
              fieldErrors: {
                'Dummy+echo': ['Invalid'],
                minutesAfter: ['Out of range', req.url, 'Dummy%2Becho', 'Dummy+echo'],
              },
            }),
      );
      return;
    }
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(RESPONSES[status]));
  });
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
});

afterEach(() => {
  envelope = undefined;
  disposeOneBusAwayService();
});

type ServiceConfig = Parameters<typeof initOneBusAwayService>[0];

function config(overrides: Partial<ServiceConfig> = {}): ServiceConfig {
  return {
    apiKey: 'TEST',
    baseUrl,
    rateLimitRequests: 100,
    rateLimitWindowMs: 60_000,
    rateLimitMaxWaitMs: 1_000,
    ...overrides,
  };
}

/** Resolves a service promise to the rejected McpError. */
async function caught(promise: Promise<unknown>): Promise<McpError> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(McpError);
  return err as McpError;
}

describe('timetable envelopes', () => {
  it('keeps NoServiceThatDay with a timetable as an empty success', async () => {
    initOneBusAwayService(config());
    envelope = {
      code: 510,
      text: 'NoServiceThatDay',
      data: { entry: { routeId: 'r', scheduleDate: 0, stopTripGroupings: [] } },
    };
    const result = await runToolContract(getScheduleForRoute, { routeId: 'r' });
    expect(result.structuredContent).toMatchObject({ trips: [], tripCount: 0 });
    expect(contentText(result.content)).toMatch(/No trips/);
  });

  it.each([undefined, 'Asia/Tokyo'])('retains stop-agency precedence (%s)', async (timezone) => {
    initOneBusAwayService(config());
    envelope = stopEnvelope([{ id: '29', timezone }]);
    const result = await runToolContract(getScheduleForStop, { stopId: '29_2118' });
    expect(result.structuredContent).toMatchObject({ timezone: timezone ?? 'UTC' });
  });

  it('uses the scheduled route agency only when the stop agency is absent', async () => {
    initOneBusAwayService(config());
    envelope = stopEnvelope([]);
    const result = await runToolContract(getScheduleForStop, { stopId: '29_2118' });
    expect(result.structuredContent).toMatchObject({ timezone: 'America/Los_Angeles' });
    expect(contentText(result.content)).toContain('06:39 America/Los_Angeles (1798468740000)');
    expect(contentText(result.content)).toContain('Dec 28, 2026 America/Los_Angeles');
  });

  it('distinguishes range failure from other code 510 envelopes', async () => {
    initOneBusAwayService(config());
    envelope = { code: 510, text: 'ServiceDateOutOfRange' };
    const result = await runToolContract(getScheduleForRoute, { routeId: 'r', date: '2027-04-07' });
    expect(result.structuredContent).toMatchObject({
      error: {
        code: JsonRpcErrorCode.ValidationError,
        data: {
          reason: 'service_date_out_of_range',
          recovery: { hint: expect.stringContaining('today') },
        },
      },
    });
    expect(contentText(result.content)).toMatch(/coverage.*today/is);
  });

  it.each([404, 200])('names both inputs on a dated trip miss over HTTP %i', async (status) => {
    initOneBusAwayService(config());
    if (status === 200) envelope = RESPONSES[404];
    const result = await runToolContract(getTrip, { tripId: '404', serviceDateMs: 1798353000 });
    expect(result.structuredContent).toMatchObject({
      error: {
        code: JsonRpcErrorCode.NotFound,
        data: {
          id: '404',
          reason: 'trip_not_found',
          serviceDateMs: 1798353000,
          recovery: {
            hint: expect.stringMatching(
              /same arrival or vehicle.*check the returned serviceDateMs.*onebusaway_get_schedule_for_route/s,
            ),
          },
        },
      },
    });
    const text = contentText(result.content);
    for (const part of [
      'tripId',
      '404',
      'serviceDateMs',
      '1798353000',
      'same arrival or vehicle',
      'check the returned serviceDateMs',
      'includeStopTimes',
    ])
      expect(text).toContain(part);
  });

  it.each([{ code: 510, text: 'NoServiceThatDay' }, { code: 510, text: 'unknown' }, { code: 599 }])(
    'reports unrecognized or incomplete failure %j as upstream failure',
    async (body) => {
      initOneBusAwayService(config());
      envelope = body;
      for (const result of [
        await runToolContract(getScheduleForRoute, { routeId: 'r' }),
        await runToolContract(getScheduleForStop, { stopId: 's' }),
        await runToolContract(getTrip, { tripId: 't', serviceDateMs: 0 }),
      ]) {
        expect(result.structuredContent).toMatchObject({
          error: { code: JsonRpcErrorCode.ServiceUnavailable },
        });
        expect(contentText(result.content)).not.toContain('_not_found');
      }
    },
  );
});

function stopEnvelope(agencies: { id: string; timezone?: string | undefined }[]) {
  return {
    code: 200,
    data: {
      entry: {
        date: 1798528200000,
        stopRouteSchedules: [
          {
            routeId: '40_535',
            stopRouteDirectionSchedules: [
              {
                tripHeadsign: 'Lynnwood',
                scheduleStopTimes: [{ departureTime: 1798468740000, tripId: 't' }],
              },
            ],
          },
        ],
      },
      references: {
        routes: [{ id: '40_535', agencyId: '40' }],
        agencies: [...agencies, { id: '40', timezone: 'America/Los_Angeles' }],
        stops: [],
      },
    },
  };
}

describe('classification of upstream failures (current behavior)', () => {
  it.each(['200', '404'])(
    'treats search envelope 404 over HTTP %s as an empty result',
    async (query) => {
      initOneBusAwayService(config());
      const service = getOneBusAwayService();
      const ctx = createMockContext();
      await expect(service.searchRoutes({ query }, ctx)).resolves.toEqual({
        routes: [],
        limitExceeded: false,
      });
      await expect(service.searchStops({ query }, ctx)).resolves.toEqual({
        stops: [],
        limitExceeded: false,
      });
    },
  );

  it('HTTP 404 → NotFound carrying the contract reason and discovery hint', async () => {
    initOneBusAwayService(config());
    const err = await caught(
      getOneBusAwayService().getArrivals({ stopId: '404' }, createMockContext()),
    );
    expect(err.code).toBe(JsonRpcErrorCode.NotFound);
    expect(err.data).toMatchObject({ reason: 'stop_not_found', id: '404' });
  });

  it('HTTP 429 → RateLimited, retryable', async () => {
    initOneBusAwayService(config());
    const err = await caught(
      getOneBusAwayService().getArrivals({ stopId: '429' }, createMockContext()),
    );
    expect(err.code).toBe(JsonRpcErrorCode.RateLimited);
    expect(err.data).toMatchObject({ reason: 'rate_limited', retryable: true, retryAfter: 5 });
  });

  it('HTTP 500 → ServiceUnavailable', async () => {
    initOneBusAwayService(config());
    const err = await caught(
      getOneBusAwayService().getArrivals({ stopId: '500' }, createMockContext()),
    );
    expect(err.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(err.message).toContain('OneBusAway API error: 500');
  });

  it('connection refused → ServiceUnavailable naming the connection failure', async () => {
    const closed = createServer();
    await new Promise<void>((resolve) => closed.listen(0, '127.0.0.1', resolve));
    const { port } = closed.address() as AddressInfo;
    await new Promise<void>((resolve) => closed.close(() => resolve()));

    initOneBusAwayService(config({ baseUrl: `http://127.0.0.1:${port}` }));
    const err = await caught(
      getOneBusAwayService().getArrivals({ stopId: '1_570' }, createMockContext()),
    );
    expect(err.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(err.message).toBe('Cannot connect to OneBusAway API.');
  });
});

it.each([400, 401, 429, 502, 503])(
  'keeps HTTP %i diagnostics out of SDK error chains and both tool surfaces',
  async (status) => {
    initOneBusAwayService(config({ apiKey: 'Dummy+echo' }));
    const stopId = String(status);
    const result = await runToolContract(getArrivals, { stopId });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result)).not.toContain('Dummy');
    if (status === 400) {
      expect(JSON.stringify(result.structuredContent)).toContain('Out of range');
      expect(result.content).toContainEqual(
        expect.objectContaining({ text: expect.stringContaining('minutesAfter') }),
      );
    }
    disposeOneBusAwayService();
    initOneBusAwayService(config({ apiKey: 'Dummy+echo' }));
    const err = await caught(getOneBusAwayService().getArrivals({ stopId }, createMockContext()));
    expect(err.cause).toBeUndefined();
  },
);

it('keeps stop and route resource errors free of upstream diagnostics', async () => {
  initOneBusAwayService(config({ apiKey: 'Dummy+echo' }));
  const ctx = createMockContext();
  const stop = await caught(Promise.resolve(stopResource.handler({ stopId: '400' }, ctx)));
  const route = await caught(Promise.resolve(routeResource.handler({ routeId: '503' }, ctx)));
  expect(stop.code).toBe(JsonRpcErrorCode.ValidationError);
  expect(route.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
  for (const err of [stop, route]) {
    expect(err.message).not.toContain('Dummy');
    expect(err.cause).toBeUndefined();
  }
});

describe('HTTP 400 from upstream (#30)', () => {
  it.each([
    null,
    { fieldErrors: { route: 'unsupported' } },
    { fieldErrors: { route: [' ', 'Dummy%2becho', 'Dummy+echo'], 'Dummy+echo': ['Invalid'] } },
  ])('falls back to input guidance for unusable field errors (%j)', (body) => {
    const error = invalidUpstreamRequest(body, 'Dummy+echo');
    expect(error.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(error.message).toBe('OneBusAway rejected the request as invalid (400).');
    expect(error.data).toMatchObject({
      retryable: false,
      recovery: { hint: expect.stringContaining('Check the supplied inputs') },
    });
  });

  it('filters both query encodings of a credential and keeps unrelated reasons', () => {
    const error = invalidUpstreamRequest(
      { fieldErrors: { route: ['Dummy+echo', 'Dummy%20echo', 'Unknown route'] } },
      'Dummy echo',
    );
    expect(error.message).not.toContain('Dummy');
    expect(error.message).toContain('Unknown route');
  });

  it.each([
    [
      'getArrivals',
      () => getOneBusAwayService().getArrivals({ stopId: '400' }, createMockContext()),
    ],
    ['getTrip', () => getOneBusAwayService().getTrip({ tripId: '400' }, createMockContext())],
  ])('%s: 400 → non-retryable ValidationError carrying the field errors', async (_name, call) => {
    initOneBusAwayService(config());
    const err = await caught(call());
    expect(err.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(err.data).toMatchObject({ retryable: false });
    expect(err.message).toContain('Invalid field value for field \\"minutesAfter\\".');
    expect(err.message).not.toMatch(/unavailable/i);
  });

  it('reaches both client surfaces of a tool call as a non-retryable validation error', async () => {
    initOneBusAwayService(config());
    const result = await runToolContract(getArrivals, { stopId: '400' });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      error: { code: JsonRpcErrorCode.ValidationError, data: { retryable: false } },
    });
    const text = contentText(result.content as Array<{ type: string; text?: string }>);
    expect(text).toContain('fieldErrors');
    expect(text).toContain('not retryable');
    expect(text).toMatch(/Recovery: Correct the input/);
  });
});
