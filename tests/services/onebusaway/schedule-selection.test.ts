/**
 * @fileoverview Local schedule selectors, projections and paging through the SDK boundary.
 * @module tests/services/onebusaway/schedule-selection.test
 */

import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { getBlock } from '@/mcp-server/tools/definitions/get-block.tool.js';
import { getScheduleForRoute } from '@/mcp-server/tools/definitions/get-schedule-for-route.tool.js';
import { getScheduleForStop } from '@/mcp-server/tools/definitions/get-schedule-for-stop.tool.js';
import { replayOneBusAway } from '../../fixtures/onebusaway-replay.js';
import { contentText, expectContentParity } from '../../tools/format-parity.helper.js';

let data: unknown;
const requests = replayOneBusAway(() => ({ code: 200, data }));

it.each([
  ['a', 'a', 'Asia/Tokyo', 'UTC'],
  ['a', 'b', 'Asia/Tokyo', 'UTC'],
  ['a', 'a', 'America/Los_Angeles', 'America/Los_Angeles'],
] as const)(
  'checks repeated operator references %s and %s in both orders (%s)',
  async (first, second, timezone, expected) => {
    const agencies = [
      { id: first, timezone: 'America/Los_Angeles' },
      { id: second, timezone },
    ];
    const routes = [
      { id: 'r', agencyId: first },
      { id: 'r', agencyId: second },
    ];
    data = {
      references: { agencies, routes },
      entry: { date: 0, stopRouteSchedules: [{ routeId: 'r', stopRouteDirectionSchedules: [] }] },
    };
    for (let order = 0; order < 2; order++) {
      const result = await runToolContract(getScheduleForStop, { stopId: '29_2118' });
      expect(result.structuredContent).toMatchObject({ timezone: expected });
      expect(contentText(result.content)).toContain(expected);
      agencies.reverse();
      routes.reverse();
    }
  },
);

it.each([
  ['America/Los_Angeles', 'America/Los_Angeles'],
  ['Asia/Tokyo', 'UTC'],
  ['invalid', 'UTC'],
  [undefined, 'UTC'],
] as const)(
  'checks every scheduled agency before selection with a second zone of %s',
  async (timezone, expected) => {
    const agencies = [
      { id: 'a', timezone: 'America/Los_Angeles' },
      { id: 'b', timezone },
    ];
    const routes = [
      { id: 'r', agencyId: 'a' },
      { id: 's', agencyId: 'b' },
    ];
    data = {
      references: { agencies, routes },
      entry: {
        date: 0,
        stopRouteSchedules: routes.map(({ id }) => ({
          routeId: id,
          stopRouteDirectionSchedules: [
            { tripHeadsign: 'H', scheduleStopTimes: [{ departureTime: 5, tripId: id }] },
          ],
        })),
      },
    };
    for (let i = 0; i < 2; i++) {
      const result = await runToolContract(getScheduleForStop, {
        stopId: '29_2118',
        routeId: 'r',
        departureBeforeMs: 6,
      });
      expect(result.structuredContent).toMatchObject({
        timezone: expected,
        selection: { total: 2, returned: 1 },
      });
      expect(contentText(result.content)).toContain(expected);
      agencies.reverse();
      routes.reverse();
    }
    expect(requests).toHaveLength(2);
  },
);

it.each([[], ['unreferenced'], ['r', 'unreferenced']])(
  'requires every scheduled route to resolve (%s)',
  async (...ids: string[]) => {
    data = {
      references: {
        agencies: [{ id: 'a', timezone: 'Asia/Tokyo' }],
        routes: [{ id: 'r', agencyId: 'a' }],
      },
      entry: {
        date: 0,
        stopRouteSchedules: ids.map((routeId) => ({ routeId, stopRouteDirectionSchedules: [] })),
      },
    };
    const result = await runToolContract(getScheduleForStop, { stopId: '29_2118' });
    expect(result.structuredContent).toMatchObject({ timezone: 'UTC' });
  },
);

const stops = [100, 89000, 90000].map((departureTime, i) => ({
  stopId: `s${i}`,
  arrivalTime: departureTime - 1,
  departureTime,
}));

it.each([
  { tripId: 'a' },
  { departureFromSec: 89000 },
  { departureBeforeSec: 101 },
  { departureFromSec: 89000, departureBeforeSec: 89001 },
])('selects whole block trips before projection %j', async (selectors) => {
  const trip = {
    tripId: 'a',
    accumulatedSlackTime: 1903,
    distanceAlongBlock: 1,
    blockStopTimes: stops.map((stopTime) => ({ stopTime })),
  };
  data = {
    entry: {
      id: 'b',
      configurations: [
        { activeServiceIds: ['A'], trips: [trip] },
        { activeServiceIds: ['B'], trips: [] },
        { activeServiceIds: ['C'], trips: [trip] },
      ],
    },
  };
  const result = await runToolContract(getBlock, {
    blockId: 'b',
    includeStopTimes: false,
    ...selectors,
  });
  const summary = {
    stopCount: 3,
    firstStop: { stopId: 's0', stopName: null, departureTime: 100 },
    lastStop: { stopId: 's2', stopName: null, arrivalTime: 89999 },
  };
  expect(result.structuredContent).toMatchObject({
    trips: [summary],
    alternateConfigurations: [{ trips: [] }, { trips: [summary] }],
    selection: { ...selectors, total: 2, returned: 2 },
  });
  expect(contentText(result.content)).toContain('24:59');
  expect(contentText(result.content)).not.toContain('s1');
  expectContentParity(result.content, result.structuredContent);
});

const entry = {
  routeId: 'r',
  scheduleDate: 0,
  stopTripGroupings: [
    {
      directionId: 0,
      tripsWithStopTimes: [
        { tripId: 'late', stopTimes: stops.slice(1) },
        { tripId: 'early', stopTimes: stops },
        { tripId: 'untimed' },
      ],
    },
    {
      directionId: 'B',
      tripsWithStopTimes: [{ tripId: 'other', stopTimes: stops }, { tripId: 'otherUnknown' }],
    },
    { tripsWithStopTimes: [{ tripId: 'unknown' }] },
  ],
};

it.each([
  { args: { tripId: 'late' }, ids: ['late'] },
  { args: { tripId: 'other' }, ids: [] },
  { args: { departureFromSec: 89000 }, ids: ['early', 'late'] },
  { args: { departureBeforeSec: 89000 }, ids: ['early'] },
  { args: { departureFromSec: 89000, departureBeforeSec: 89001 }, ids: ['early', 'late'] },
  { args: {}, ids: ['early', 'late', 'untimed'] },
])('applies direction before $args and pages the stable selection', async ({ args, ids }) => {
  data = { entry };
  for (const includeStopTimes of [false, true]) {
    const input = { routeId: 'r', directionId: '0', date: '2026-12-28', ...args, includeStopTimes };
    const all = await runToolContract(getScheduleForRoute, input);
    const { trips } = getScheduleForRoute.output.parse(all.structuredContent);
    expect(trips.map((t) => t.tripId)).toEqual(ids);
    expect(all.structuredContent).toMatchObject({
      selection: { directionId: '0', total: 6, returned: ids.length, ...args },
      tripCount: ids.length,
    });
    const combined = [];
    for (let offset = 0; offset <= ids.length; offset++) {
      const result = await runToolContract(getScheduleForRoute, { ...input, limit: 1, offset });
      const page = getScheduleForRoute.output.parse(result.structuredContent);
      combined.push(...page.trips);
      expect(page.total).toBe(ids.length);
      const text = contentText(result.content);
      expect(text).toContain('directionId: 0');
      expect(text).not.toContain('otherUnknown');
      if ('departureBeforeSec' in args || 'departureFromSec' in args)
        expect(text).toContain('Departure times unavailable for trips: untimed');
      if (!ids.length) expect(text).toContain('No trips matched the applied selection');
      if (offset + 1 < ids.length) expect(text).toContain(`offset=${offset + 1}`);
    }
    expect(combined).toEqual(trips);
  }
  for (const params of requests) {
    expect(params.get('date')).toBe('2026-12-28');
    for (const key of [
      'directionId',
      'limit',
      'offset',
      'tripId',
      'departureFromSec',
      'departureBeforeSec',
    ])
      expect(params.has(key)).toBe(false);
  }
});

it.each(['', '  '])('retains unknown directions with blank selector %j', async (directionId) => {
  data = { entry };
  const result = await runToolContract(getScheduleForRoute, { routeId: 'r', directionId });
  expect(result.structuredContent).not.toHaveProperty('selection');
  expect(
    getScheduleForRoute.output.parse(result.structuredContent).trips.map((t) => t.directionId),
  ).toEqual(['0', '0', '0', 'B', 'B', null]);
});

it.each([
  { groups: entry.stopTripGroupings, notice: 'Known direction IDs: 0, B' },
  { groups: entry.stopTripGroupings.slice(-1), notice: 'directions are unknown' },
  { groups: [], notice: 'Service may not operate' },
])('distinguishes $notice from an exhausted page', async ({ groups, notice }) => {
  data = { entry: { ...entry, stopTripGroupings: groups } };
  const result = await runToolContract(getScheduleForRoute, {
    routeId: 'r',
    directionId: 'b',
    offset: 3,
    departureFromSec: 0,
  });
  expect(result.structuredContent).toMatchObject({
    total: 0,
    count: 0,
    tripCount: 0,
    trips: [],
    notice: expect.stringContaining(notice),
  });
  expect(contentText(result.content)).toContain(notice);
  expect(contentText(result.content)).not.toContain('exhausted');
});
