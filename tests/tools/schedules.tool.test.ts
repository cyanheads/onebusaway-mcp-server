/**
 * @fileoverview Tests for schedule tools: get-schedule-for-stop, get-schedule-for-route.
 * @module tests/tools/schedules.tool.test
 */

import { getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getScheduleForRoute } from '@/mcp-server/tools/definitions/get-schedule-for-route.tool.js';
import { getScheduleForStop } from '@/mcp-server/tools/definitions/get-schedule-for-stop.tool.js';
import { formatEpoch } from '@/mcp-server/tools/format-helpers.js';
import { contentText, expectContentParity } from './format-parity.helper.js';
import { createToolContext } from './tool-context.helper.js';

vi.mock('@/services/onebusaway/onebusaway-service.js', () => ({
  getOneBusAwayService: vi.fn(),
}));

import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const mockService = {
  getScheduleForStop: vi.fn(),
  getScheduleForRoute: vi.fn(),
};

beforeEach(() => {
  vi.mocked(getOneBusAwayService).mockReturnValue(mockService as never);
  vi.clearAllMocks();
});

const NOW_MS = 1748000000000;

/** Unix ms for stop schedule departure times (OBA schedule-for-stop returns Unix ms). */
const DEP_TIME_1 = NOW_MS + 2 * 60 * 1000; // 2 min after base time
const DEP_TIME_2 = NOW_MS + 8 * 60 * 1000; // 8 min after base time

/** Seconds from midnight for route schedule stop times. */
const ARR_TIME_A = 8 * 3600; // 08:00
const DEP_TIME_A = 8 * 3600 + 60; // 08:01
const ARR_TIME_B = 8 * 3600 + 2 * 60; // 08:02
const DEP_TIME_B = 8 * 3600 + 3 * 60; // 08:03

const STOP_SCHEDULE = {
  timezone: 'America/Los_Angeles',
  stopId: '1_75403',
  stopName: 'University Way NE & NE 42nd St',
  serviceDateMs: NOW_MS,
  routes: [
    {
      routeId: '1_100259',
      routeShortName: '44',
      directions: [
        {
          tripHeadsign: 'Downtown Seattle',
          departures: [
            { scheduledDepartureTime: DEP_TIME_1, tripId: 'trip_abc' },
            { scheduledDepartureTime: DEP_TIME_2, tripId: 'trip_def' },
          ],
        },
      ],
    },
  ],
};

const ROUTE_SCHEDULE = {
  timezone: 'America/Los_Angeles',
  routeId: '1_100259',
  routeShortName: '44',
  serviceDateMs: NOW_MS,
  trips: [
    {
      tripId: 'trip_abc',
      directionId: '0',
      tripHeadsign: 'Downtown Seattle',
      serviceId: 'svc_weekday',
      stops: [
        {
          stopId: '1_75400',
          stopName: 'U-District',
          arrivalTime: ARR_TIME_A,
          departureTime: DEP_TIME_A,
        },
        {
          stopId: '1_75403',
          stopName: 'University Way',
          arrivalTime: ARR_TIME_B,
          departureTime: DEP_TIME_B,
        },
      ],
    },
  ],
};

// ---- getScheduleForStop ----

describe('getScheduleForStop', () => {
  it.each([
    { date: '2027-04-07', total: undefined, coverage: true },
    { date: '2027-04-07', total: 0, coverage: true },
    { date: '2027-04-07', total: 31, coverage: false },
    { date: '', total: undefined, coverage: false },
    { date: undefined, total: 0, coverage: false },
  ])('limits coverage advice to dated empty timetables %j', async ({ date, total, coverage }) => {
    mockService.getScheduleForStop.mockResolvedValue({
      ...STOP_SCHEDULE,
      routes: [],
      ...(total !== undefined && { selection: { routeId: 'r', total, returned: 0 } }),
    });
    const result = await runToolContract(getScheduleForStop, {
      stopId: '1_75403',
      date,
      ...(total !== undefined && { routeId: 'r' }),
    });
    expect(result.structuredContent).toMatchObject({ notice: expect.any(String) });
    for (const text of [JSON.stringify(result.structuredContent), contentText(result.content)])
      expect(text.includes('timetable coverage')).toBe(coverage);
  });

  it.each(['time', 'date', 'datetime'] as const)(
    'formats %s with explicit zones independently of host TZ',
    (kind) => {
      const old = process.env.TZ;
      try {
        process.env.TZ = 'UTC';
        const result = formatEpoch(1792988700000, 'America/Los_Angeles', kind);
        process.env.TZ = 'Asia/Tokyo';
        expect(formatEpoch(1792988700000, 'America/Los_Angeles', kind)).toBe(result);
        expect(result).toContain('America/Los_Angeles');
      } finally {
        if (old === undefined) delete process.env.TZ;
        else process.env.TZ = old;
      }
    },
  );
  it('keeps the same explicit-zone text under UTC and Tokyo host timezones', () => {
    const old = process.env.TZ;
    try {
      process.env.TZ = 'UTC';
      const utc = getScheduleForStop.format!(STOP_SCHEDULE);
      process.env.TZ = 'Asia/Tokyo';
      expect(getScheduleForStop.format!(STOP_SCHEDULE)).toEqual(utc);
      expect(JSON.stringify(utc)).toContain('America/Los_Angeles');
    } finally {
      if (old === undefined) delete process.env.TZ;
      else process.env.TZ = old;
    }
  });
  it('renders the agency date and clock independently of the host timezone', () => {
    const result = {
      ...STOP_SCHEDULE,
      timezone: 'America/Los_Angeles',
      serviceDateMs: 1792988700000,
      routes: [
        {
          ...STOP_SCHEDULE.routes[0]!,
          directions: [
            {
              tripHeadsign: 'Night',
              departures: [{ scheduledDepartureTime: 1792988700000, tripId: 'night' }],
            },
          ],
        },
      ],
    };
    const text = (getScheduleForStop.format!(result)[0] as { text: string }).text;
    expect(text).toContain('21:25 America/Los_Angeles');
    expect(text).toContain('Oct 25, 2026 America/Los_Angeles');
  });
  it('describes the stop marker without promising midnight', () => {
    expect(getScheduleForStop.output.shape.serviceDateMs.description).toContain('query time');
  });
  it.each([undefined, '', '2026-10-25'])(
    'preserves the upstream marker with date %s',
    async (date) => {
      const marker = date ? 1792911600000 : 1792988700123;
      mockService.getScheduleForStop.mockResolvedValue({ ...STOP_SCHEDULE, serviceDateMs: marker });
      const result = await getScheduleForStop.handler(
        getScheduleForStop.input.parse({ stopId: '1_75403', date }),
        createToolContext(getScheduleForStop),
      );
      expect(result.serviceDateMs).toBe(marker);
      expect((getScheduleForStop.format!(result)[0] as { text: string }).text).toContain(
        String(marker),
      );
    },
  );
  it('wires stop selectors and renders selection counts through the production contract', async () => {
    const selection = {
      routeId: '1_100259',
      departureFromMs: 0,
      departureBeforeMs: DEP_TIME_2,
      total: 4,
      returned: 2,
    };
    mockService.getScheduleForStop.mockResolvedValue({ ...STOP_SCHEDULE, selection });
    const result = await runToolContract(getScheduleForStop, {
      stopId: '1_75403',
      routeId: '1_100259',
      departureFromMs: 0,
      departureBeforeMs: DEP_TIME_2,
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ selection });
    expect(mockService.getScheduleForStop).toHaveBeenCalledWith(
      { stopId: '1_75403', routeId: '1_100259', departureFromMs: 0, departureBeforeMs: DEP_TIME_2 },
      expect.anything(),
    );
    const text = result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n');
    for (const value of [
      'departureFromMs: 0',
      `departureBeforeMs: ${DEP_TIME_2}`,
      'total: 4',
      'returned: 2',
      'trip_abc',
    ])
      expect(text).toContain(value);
  });

  it.each([
    { departureFromMs: 20, departureBeforeMs: 20 },
    { departureFromMs: -1 },
    { departureBeforeMs: 0.5 },
  ])('rejects invalid stop selector %j before I/O', async (selectors) => {
    const result = await runToolContract(getScheduleForStop, { stopId: 's', ...selectors });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: { code: -32602 } });
    expect(result.content.length).toBeGreaterThan(0);
    expect(mockService.getScheduleForStop).not.toHaveBeenCalled();
  });
  it('returns stop schedule from service', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue(STOP_SCHEDULE);
    const input = getScheduleForStop.input.parse({ stopId: '1_75403' });
    const result = await getScheduleForStop.handler(input, ctx);
    expect(result.stopId).toBe('1_75403');
    expect(result.routes).toHaveLength(1);
    expect(result.routes[0]!.directions[0]!.departures).toHaveLength(2);
  });

  it('enriches with queriedStop and routeCount', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue(STOP_SCHEDULE);
    const input = getScheduleForStop.input.parse({ stopId: '1_75403' });
    await getScheduleForStop.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.queriedStop).toBe('1_75403');
    expect(enrichment.routeCount).toBe(1);
    expect(enrichment.notice).toBeUndefined();
  });

  it('enriches with notice when no routes found', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue({ ...STOP_SCHEDULE, routes: [] });
    const input = getScheduleForStop.input.parse({ stopId: '1_75403' });
    await getScheduleForStop.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.routeCount).toBe(0);
    expect(enrichment.notice).toMatch(/no scheduled stop times/i);
  });

  it('echoes date in enrichment when provided', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue(STOP_SCHEDULE);
    const input = getScheduleForStop.input.parse({ stopId: '1_75403', date: '2026-05-23' });
    await getScheduleForStop.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.date).toBe('2026-05-23');
  });

  it('passes date when provided', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue(STOP_SCHEDULE);
    const input = getScheduleForStop.input.parse({ stopId: '1_75403', date: '2026-05-23' });
    await getScheduleForStop.handler(input, ctx);
    expect(mockService.getScheduleForStop).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-05-23' }),
      ctx,
    );
  });

  it('omits empty date from service call', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockResolvedValue(STOP_SCHEDULE);
    const input = getScheduleForStop.input.parse({ stopId: '1_75403', date: '' });
    await getScheduleForStop.handler(input, ctx);
    expect(mockService.getScheduleForStop).toHaveBeenCalledWith(
      expect.not.objectContaining({ date: expect.anything() }),
      ctx,
    );
  });

  it('propagates service errors', async () => {
    const ctx = createToolContext(getScheduleForStop);
    mockService.getScheduleForStop.mockRejectedValue(new Error('stop not found'));
    const input = getScheduleForStop.input.parse({ stopId: 'bad_id' });
    await expect(getScheduleForStop.handler(input, ctx)).rejects.toThrow();
  });

  it('formats schedule with stop ID and route ID', () => {
    const blocks = getScheduleForStop.format!(STOP_SCHEDULE);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('1_100259');
    expect(text).toContain('44');
    expect(text).toContain('trip_abc');
    // service date shown as human-readable text AND raw ms for format parity
    expect(text).toMatch(/service date/i);
    expect(text).toContain(NOW_MS.toString());
    // departure times shown as HH:MM alongside raw ms
    expect(text).toMatch(/\d{2}:\d{2}/);
    expect(text).toContain(DEP_TIME_1.toString());
    expect(text).toContain('(2 stop times)');
  });
});

// ---- getScheduleForRoute ----

describe('getScheduleForRoute', () => {
  it('retains every trip without paging and uses a hundred only for offset alone', async () => {
    mockService.getScheduleForRoute.mockResolvedValue({
      ...ROUTE_SCHEDULE,
      trips: Array.from({ length: 301 }, (_, i) => ({
        ...ROUTE_SCHEDULE.trips[0]!,
        tripId: String(i),
      })),
    });
    const args = { routeId: '1_100259' };
    const unpaged = await runToolContract(getScheduleForRoute, args);
    expect(unpaged.structuredContent).toMatchObject({ tripCount: 301 });
    expect(unpaged.structuredContent).not.toHaveProperty('total');
    expect(unpaged.structuredContent).not.toHaveProperty('count');
    expect(unpaged.structuredContent).not.toHaveProperty('nextOffset');
    const trips = getScheduleForRoute.output.parse(unpaged.structuredContent).trips;
    expect(trips).toHaveLength(301);
    const combined = [];
    for (const offset of [0, 100, 200, 300, 301, 302]) {
      const page = await runToolContract(getScheduleForRoute, { ...args, offset });
      const rows = getScheduleForRoute.output.parse(page.structuredContent).trips;
      expect(page.structuredContent).toMatchObject({
        total: 301,
        tripCount: 301,
        count: offset < 300 ? 100 : offset === 300 ? 1 : 0,
      });
      combined.push(...rows);
      const text = contentText(page.content);
      expect(text).toContain('**Total matches:** 301');
      if (offset < 300) {
        expect(page.structuredContent).toMatchObject({ nextOffset: offset + 100 });
        expect(text).toContain(`offset=${offset + 100}`);
      } else {
        expect(page.structuredContent).not.toHaveProperty('nextOffset');
        expect(text).not.toContain('Continue');
        if (offset > 300) expect(text).toContain('exhausted');
      }
    }
    expect(combined).toEqual(trips);
    const large = await runToolContract(getScheduleForRoute, { ...args, limit: 5000 });
    expect(large.structuredContent).toMatchObject({ total: 301, count: 301, trips });
  });

  it('keeps missing times alongside continuation guidance', async () => {
    const trip = ROUTE_SCHEDULE.trips[0]!;
    const selection = { directionId: '0', total: 5, returned: 2 };
    mockService.getScheduleForRoute.mockResolvedValue({
      ...ROUTE_SCHEDULE,
      selection,
      trips: [
        { ...trip, stops: [], stopTimesUnavailable: true },
        { ...trip, tripId: 'later' },
      ],
    });
    const result = await runToolContract(getScheduleForRoute, {
      routeId: '1_100259',
      directionId: '0',
      limit: 1,
      includeStopTimes: true,
    });
    expect(result.structuredContent).toMatchObject({
      selection,
      total: 2,
      count: 1,
      nextOffset: 1,
      tripCount: 2,
      trips: [{ tripId: 'trip_abc', stops: [] }],
      notice: expect.stringContaining('Stop times unavailable'),
    });
    expect(contentText(result.content)).toContain('offset=1');
    expectContentParity(result.content, result.structuredContent);
  });

  it.each([true, false])(
    'shows direction even when includeStopTimes is %s',
    async (includeStopTimes) => {
      const trip = ROUTE_SCHEDULE.trips[0]!;
      mockService.getScheduleForRoute.mockResolvedValue({
        ...ROUTE_SCHEDULE,
        trips: [trip, { ...trip, tripId: 'other', directionId: null }],
      });
      const result = await runToolContract(getScheduleForRoute, {
        routeId: '1_100259',
        includeStopTimes,
      });
      expect(result.structuredContent).toMatchObject({
        trips: [{ directionId: '0' }, { directionId: null }],
      });
      const text = result.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n');
      expect(text).toContain('**Direction ID:** 0');
      expect(text).toContain('**Direction ID:** none');
    },
  );

  it('wires exact trip selection and renders counts through the production contract', async () => {
    const selection = { tripId: 'trip_abc', total: 8, returned: 1 };
    mockService.getScheduleForRoute.mockResolvedValue({ ...ROUTE_SCHEDULE, selection });
    const result = await runToolContract(getScheduleForRoute, {
      routeId: '1_100259',
      tripId: 'trip_abc',
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ selection });
    expect(mockService.getScheduleForRoute).toHaveBeenCalledWith(
      { routeId: '1_100259', tripId: 'trip_abc' },
      expect.anything(),
    );
    const text = result.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n');
    for (const value of ['tripId: trip_abc', 'total: 8', 'returned: 1'])
      expect(text).toContain(value);
  });

  it.each([
    { limit: 0 },
    { limit: 1.2 },
    { offset: -1 },
    { offset: 0.5 },
    { directionId: true },
    { directionId: '0', tripId: 't', departureFromSec: 1 },
    { tripId: 't', departureFromSec: 0 },
    { tripId: 't', departureBeforeSec: 1 },
    { departureFromSec: 2, departureBeforeSec: 1 },
    { departureFromSec: 0, departureBeforeSec: 0 },
    { departureFromSec: -1 },
    { departureBeforeSec: 1.5 },
  ])('rejects invalid route selector %j before I/O', async (selectors) => {
    const result = await runToolContract(getScheduleForRoute, {
      routeId: 'r',
      ...selectors,
    } as never);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: { code: -32602 } });
    expect(result.content.length).toBeGreaterThan(0);
    expect(mockService.getScheduleForRoute).not.toHaveBeenCalled();
  });
  it('returns route schedule from service with full detail requested', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockResolvedValue(ROUTE_SCHEDULE);
    const input = getScheduleForRoute.input.parse({ routeId: '1_100259', includeStopTimes: true });
    const result = await getScheduleForRoute.handler(input, ctx);
    expect(result.routeId).toBe('1_100259');
    expect(result.trips).toHaveLength(1);
    const [trip] = result.trips;
    if (!trip || !('stops' in trip)) throw new Error('Expected full stop times');
    expect(trip.stops).toHaveLength(2);
  });

  it('enriches with queriedRoute and tripCount', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockResolvedValue(ROUTE_SCHEDULE);
    const input = getScheduleForRoute.input.parse({ routeId: '1_100259' });
    await getScheduleForRoute.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.queriedRoute).toBe('1_100259');
    expect(enrichment.tripCount).toBe(1);
    expect(enrichment.notice).toBeUndefined();
  });

  it('enriches with notice when no trips found', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockResolvedValue({ ...ROUTE_SCHEDULE, trips: [] });
    const input = getScheduleForRoute.input.parse({ routeId: '1_100259' });
    await getScheduleForRoute.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.tripCount).toBe(0);
    expect(enrichment.notice).toMatch(/no trips/i);
  });

  it('echoes date in enrichment when provided', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockResolvedValue(ROUTE_SCHEDULE);
    const input = getScheduleForRoute.input.parse({ routeId: '1_100259', date: '2026-05-23' });
    await getScheduleForRoute.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.date).toBe('2026-05-23');
  });

  it('passes date when provided', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockResolvedValue(ROUTE_SCHEDULE);
    const input = getScheduleForRoute.input.parse({ routeId: '1_100259', date: '2026-05-23' });
    await getScheduleForRoute.handler(input, ctx);
    expect(mockService.getScheduleForRoute).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-05-23' }),
      ctx,
    );
  });

  it('propagates service errors', async () => {
    const ctx = createToolContext(getScheduleForRoute);
    mockService.getScheduleForRoute.mockRejectedValue(new Error('route not found'));
    const input = getScheduleForRoute.input.parse({ routeId: 'bad_id' });
    await expect(getScheduleForRoute.handler(input, ctx)).rejects.toThrow();
  });

  it('formats schedule with route ID, trip ID, and stops', () => {
    const blocks = getScheduleForRoute.format!(ROUTE_SCHEDULE);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('1_100259');
    expect(text).toContain('44');
    expect(text).toContain('trip_abc');
    expect(text).toContain('1_75403');
    expect(text).toContain(
      'Departs U-District at 08:01, arrives University Way at 08:02 — 2 stops',
    );
    // service date shown as human-readable text AND raw ms for format parity
    expect(text).toMatch(/service date/i);
    expect(text).toContain(NOW_MS.toString());
    // stop times shown as HH:MM alongside raw seconds-from-midnight for format parity
    expect(text).toMatch(/\d{2}:\d{2}/);
    expect(text).toContain(ARR_TIME_A.toString());
  });

  it('formats empty trips list', () => {
    const empty = { ...ROUTE_SCHEDULE, trips: [] };
    const text = (getScheduleForRoute.format!(empty)[0] as { text: string }).text;
    expect(text).toContain('1_100259');
    expect(text).toContain('0');
  });
});
