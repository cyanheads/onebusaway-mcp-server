/**
 * @fileoverview Discovery request parameters and response parity through the SDK.
 * @module tests/tools/discovery.tool.test
 */

import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, expect, it } from 'vitest';
import { findRoutes } from '@/mcp-server/tools/definitions/find-routes.tool.js';
import { findStops } from '@/mcp-server/tools/definitions/find-stops.tool.js';
import { listRoutesForAgency } from '@/mcp-server/tools/definitions/list-routes-for-agency.tool.js';
import { searchRoutes } from '@/mcp-server/tools/definitions/search-routes.tool.js';
import { searchStops } from '@/mcp-server/tools/definitions/search-stops.tool.js';
import { replayOneBusAway } from '../fixtures/onebusaway-replay.js';

const center = { lat: 47.61, lon: -122.335 };
const stop = {
  id: '1_75403',
  code: '75403',
  name: 'Benton',
  lat: 47.654503,
  lon: -122.30513,
  routeIds: [],
};
const route = { id: '1_2', agencyId: '1', shortName: '45', type: 3 };
let data: { list: unknown[]; limitExceeded: boolean; outOfRange?: boolean };
const requests = replayOneBusAway(() => ({
  data: { ...data, references: { agencies: [], routes: [] } },
}));
beforeEach(() => {
  data = { list: [], limitExceeded: false };
});

it('keeps the provider order and overflow even when a search prefix contains repeated IDs', async () => {
  data = { list: [stop, stop, { ...stop, id: '1_1' }], limitExceeded: true };
  const r = await runToolContract(
    searchStops,
    searchStops.input.parse({ query: 'St', maxCount: 3 }),
  );
  expect(r.structuredContent).toMatchObject({
    stops: [{ id: '1_75403' }, { id: '1_75403' }, { id: '1_1' }],
    limitExceeded: true,
    shown: 3,
    cap: 3,
  });
  expect(requests[0]?.get('maxCount')).toBe('3');
  expect(JSON.stringify(r.content)).toContain('Showing 3 with maxCount 3');
});

it('reports the closest code fallback and distance alongside a clamp', async () => {
  data.list = [stop];
  const r = await runToolContract(
    findStops,
    findStops.input.parse({ ...center, query: '75403', radius: 1700 }),
  );
  expect(r.structuredContent).toMatchObject({
    stops: [{ distanceMeters: 5431 }],
    notice: expect.stringMatching(/1700 to 1600.*closest.*1_75403.*5431/i),
  });
  expect(JSON.stringify(r.content)).toMatch(/closest.*1_75403.*5431/i);
  expect(JSON.stringify(r.content)).toContain('Distance');
  expect(r.structuredContent).not.toHaveProperty('outOfRange');
  expect(r.structuredContent).not.toHaveProperty('truncated');
});

it('keeps square corners outside the circle without calling them fallback matches', async () => {
  data.list = [{ ...stop, lat: 0.0026, lon: 0.0026 }];
  const r = await runToolContract(
    findStops,
    findStops.input.parse({ lat: 0, lon: 0, query: '75403' }),
  );
  expect(r.structuredContent).toMatchObject({ stops: [{ distanceMeters: 409 }] });
  expect(r.structuredContent).not.toHaveProperty('notice');
  expect(JSON.stringify(r.content)).toContain('409');
});

it.each(['latSpan', 'lonSpan'])(
  'reports ignored %s and the applied radius even outside coverage',
  async (span) => {
    data.outOfRange = true;
    const r = await runToolContract(
      findRoutes,
      findRoutes.input.parse({ ...center, [span]: 0.01, radius: 1601 }),
    );
    expect(requests[0]?.has(span)).toBe(false);
    expect(requests[0]?.get('radius')).toBe('1600');
    expect(r.structuredContent).toMatchObject({
      outOfRange: true,
      notice: expect.stringContaining(`${span} was ignored`),
    });
    for (const surface of [r.structuredContent, r.content]) {
      const text = JSON.stringify(surface);
      expect(text).toContain('latSpan');
      expect(text).toContain('lonSpan');
      expect(text).toContain('1600 m');
      expect(text).toContain('onebusaway_list_agencies');
      expect(text).not.toContain('larger radius');
    }
  },
);

it('uses the unrounded east-west bound before reporting a code fallback', async () => {
  data.list = [{ ...stop, lat: 0, lon: 0.0027 }];
  const result = await runToolContract(findStops, { lat: 0, lon: 0, query: '75403' });
  expect(result.structuredContent).toMatchObject({
    stops: [{ distanceMeters: 300 }],
    notice: expect.stringContaining('outside the search square'),
  });
});
it('keeps explicit stop coverage and handles a short empty overflow at the cap', async () => {
  data = { list: [], limitExceeded: true, outOfRange: true };
  const r = await runToolContract(findStops, findStops.input.parse({ ...center, maxCount: 251 }));
  expect(requests[0]?.get('maxCount')).toBe('250');
  expect(r.structuredContent).toMatchObject({
    outOfRange: true,
    limitExceeded: true,
    truncated: true,
    shown: 0,
    cap: 250,
  });
  expect(JSON.stringify(r.content)).toContain('Showing 0 with maxCount 250');
  for (const surface of [r.structuredContent, r.content]) {
    const text = JSON.stringify(surface);
    expect(text).toMatch(/251 to 250.*onebusaway_list_agencies.*split/i);
    expect(text).not.toMatch(/larger radius|raise maxCount/i);
  }
});

it('preserves false coverage on a box search and passes its count', async () => {
  data = { list: [route], limitExceeded: true, outOfRange: false };
  const r = await runToolContract(
    findRoutes,
    findRoutes.input.parse({ ...center, latSpan: 1, lonSpan: 2, maxCount: 7 }),
  );
  expect(requests[0]?.get('maxCount')).toBe('7');
  expect(requests[0]?.has('radius')).toBe(false);
  expect(r.structuredContent).toMatchObject({
    outOfRange: false,
    truncated: true,
    shown: 1,
    cap: 7,
    notice: expect.stringMatching(/raise maxCount.*50/i),
  });
  expect(JSON.stringify(r.content)).toContain('Showing 1 with maxCount 7');
  expect(JSON.stringify(r.content)).toMatch(/out of range.*false/i);
});

it('does not infer truncation from a full nearby page', async () => {
  data.list = [route];
  const r = await runToolContract(findRoutes, { ...center, maxCount: 1 });
  expect(r.structuredContent).toMatchObject({ limitExceeded: false, count: 1 });
  expect(r.structuredContent).not.toHaveProperty('truncated');
  expect(JSON.stringify(r.content)).not.toContain('Showing');
});

it('separates in-flight location reads by applied count', async () => {
  await Promise.all(
    [1, 2, 2].map((maxCount) =>
      runToolContract(findStops, findStops.input.parse({ ...center, maxCount })),
    ),
  );
  expect(requests.map((p) => p.get('maxCount')).sort()).toEqual(['1', '2']);
});

it('slices by delivered rows and refuses a non-advancing offset', async () => {
  data = { list: [stop, stop, { ...stop, id: '1_2' }], limitExceeded: true };
  const read = (offset: number) =>
    runToolContract(searchStops, searchStops.input.parse({ query: 'St', offset, maxCount: 3 }));
  const r = await read(1);
  expect(requests[0]?.get('maxCount')).toBe('4');
  expect(r.structuredContent).toMatchObject({
    stops: [{ id: '1_75403' }, { id: '1_2' }],
    nextOffset: 3,
    shown: 2,
    cap: 3,
  });
  expect(JSON.stringify(r.content)).toMatch(/nextOffset.*3/i);
  const blocked = await read(3);
  expect(blocked.structuredContent).toMatchObject({ stops: [], limitExceeded: true });
  expect(blocked.structuredContent).not.toHaveProperty('nextOffset');
  for (const surface of [blocked.structuredContent, blocked.content]) {
    expect(JSON.stringify(surface)).toMatch(/raise maxCount/i);
    expect(JSON.stringify(surface)).not.toMatch(/exhausted|unavailable/i);
  }
  expect(requests).toHaveLength(2);
});

it('allows the largest provider prefix and stops at a stalled page cap', async () => {
  data.limitExceeded = true;
  const offset = 2147483647 - 3500;
  const last = await runToolContract(searchStops, { query: 'St', offset, maxCount: 3500 });
  expect(requests[0]?.get('maxCount')).toBe('2147483647');
  expect(last.structuredContent).toMatchObject({
    stops: [],
    limitExceeded: true,
    notice: expect.stringContaining('Refine the query'),
  });
  expect(last.structuredContent).not.toHaveProperty('nextOffset');
  const bad = await runToolContract(searchStops, {
    query: 'St',
    offset: offset + 1,
    maxCount: 3500,
  });
  expect(bad.structuredContent).toMatchObject({
    error: { data: { reason: 'invalid_search_prefix' } },
  });
  expect(JSON.stringify(bad.content)).toContain('Reduce offset');
  expect(requests).toHaveLength(1);
});
it('continues past the page cap and rejects impossible prefixes before dispatch', async () => {
  const read = (offset: number) =>
    runToolContract(searchRoutes, searchRoutes.input.parse({ query: '4', offset, maxCount: 6001 }));
  data = { list: Array.from({ length: 6001 }, () => route), limitExceeded: false };
  const r = await read(6000);
  expect(requests[0]?.get('maxCount')).toBe('12000');
  expect(r.structuredContent).toMatchObject({
    routes: [{ id: '1_2' }],
    count: 1,
    limitExceeded: false,
  });
  expect(r.structuredContent).not.toHaveProperty('nextOffset');
  const end = await read(6001);
  expect(end.structuredContent).toMatchObject({
    routes: [],
    notice: expect.stringMatching(/exhausted/i),
  });
  expect(JSON.stringify(end.content)).toMatch(/exhausted/i);
  const bad = await read(2147483647);
  expect(bad.isError).toBe(true);
  expect(bad.structuredContent).toMatchObject({
    error: {
      data: {
        reason: 'invalid_search_prefix',
        recovery: { hint: expect.stringContaining('Reduce offset') },
      },
    },
  });
  expect(JSON.stringify(bad.content)).toContain('offset');
  expect(requests).toHaveLength(2);
});

it('shares the requested prefix while returning each caller’s own page', async () => {
  data = { list: [route, { ...route, id: '1_3' }], limitExceeded: true };
  const [first, second] = await Promise.all(
    [0, 1].map((offset) =>
      runToolContract(searchRoutes, { query: '4', offset, maxCount: 2 - offset }),
    ),
  );
  expect(requests).toHaveLength(1);
  expect(first?.structuredContent).toMatchObject({ count: 2, nextOffset: 2 });
  expect(second?.structuredContent).toMatchObject({ routes: [{ id: '1_3' }], nextOffset: 2 });
  expect(JSON.stringify(second?.content)).toMatch(/nextOffset.*2/i);
  expect(JSON.stringify(second?.content)).toContain('Showing 1 with maxCount 1');
});
it('filters before paging, leaving provider overflow independent of local continuation', async () => {
  data.list = [
    { ...route, id: '1_4', description: 'P&R' },
    route,
    { ...route, id: '1_1', longName: 'p&r' },
  ];
  const read = (offset: number) =>
    runToolContract(
      listRoutesForAgency,
      listRoutesForAgency.input.parse({ agencyId: '1', query: 'P&R', limit: 1, offset }),
    );
  const r = await read(0);
  expect(r.structuredContent).toMatchObject({
    total: 2,
    count: 1,
    nextOffset: 1,
    routes: [{ id: '1_1' }],
    limitExceeded: false,
  });
  expect(JSON.stringify(r.content)).toMatch(/nextOffset.*1/i);
  data.limitExceeded = true;
  const last = await read(1);
  expect(last.structuredContent).toMatchObject({
    total: 2,
    routes: [{ id: '1_4' }],
    limitExceeded: true,
  });
  expect(last.structuredContent).not.toHaveProperty('nextOffset');
  const past = await read(2);
  expect(past.structuredContent).toMatchObject({
    total: 2,
    routes: [],
    notice: expect.stringMatching(/exhausted/i),
  });
  expect(JSON.stringify(past.content)).toMatch(/exhausted/i);
  expect(requests).toHaveLength(3);
});

it.each([
  [' 535 ', '535', true],
  ['bellevue-seattle', 'Redmond - Bellevue - Seattle', true],
  [' Bellevue –  Seattle ', 'Redmond - Bellevue - Seattle', true],
  ['Sea–Tac', 'Bellevue - Sea-Tac - W. Seattle', true],
  ['seatac', 'Bellevue - Sea-Tac - W. Seattle', false],
  ['E  LINE\t/ Gare-d’été', "E Line/Gare - d'Ete", true],
  ['“a”', 'Route "Á"', true],
  ['53', '535', true],
  ['\u0301', 'Seattle', false],
  ['\u0301', 'Cafe\u0301', true],
] as const)('keeps literal matches and compares variants of %s', async (query, name, match) => {
  data.list = [{ ...route, longName: name }];
  const result = await runToolContract(listRoutesForAgency, { agencyId: '1', query });
  expect(result.structuredContent).toMatchObject({
    total: match ? 1 : 0,
    routes: match ? [{ longName: name }] : [],
  });
});

it('combines literal and folded matches before sorting and paging', async () => {
  data.list = [
    { ...route, id: '1_z', description: 'A – B' },
    { ...route, id: '1_b', longName: 'A-B' },
    { ...route, id: '1_a', shortName: 'á - B' },
  ];
  const r = await runToolContract(listRoutesForAgency, {
    agencyId: '1',
    query: 'a-b',
    limit: 1,
    offset: 1,
  });
  expect(r.structuredContent).toMatchObject({
    count: 1,
    total: 3,
    nextOffset: 2,
    routes: [{ id: '1_b', longName: 'A-B' }],
  });
  expect(JSON.stringify(r.content)).toContain('A-B');
});

it('distinguishes empty, missing and blank route queries', async () => {
  data.list = [route];
  const read = (query: string) =>
    runToolContract(
      listRoutesForAgency,
      listRoutesForAgency.input.parse({ agencyId: '1', query, limit: 4001 }),
    );
  expect((await read('')).structuredContent).toMatchObject({
    total: 1,
    notice: expect.stringContaining('4001 to 4000'),
  });
  const miss = await read('.*');
  expect(miss.structuredContent).toMatchObject({
    total: 0,
    notice: expect.stringContaining('1 route'),
  });
  expect(JSON.stringify(miss.content)).not.toMatch(/verify|no routes found for this agency/i);
  const invalid = await read('  ');
  expect(invalid.structuredContent).toMatchObject({ error: { data: { reason: 'blank_query' } } });
  expect(JSON.stringify(invalid.content)).toMatch(/omit.*query/i);
  expect(requests).toHaveLength(2);
});
