/**
 * @fileoverview Exercise route metadata and optional stop groups through the SDK.
 * @module tests/tools/route-stops.tool.test
 */

import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, expect, it } from 'vitest';
import { getRoute } from '@/mcp-server/tools/definitions/get-route.tool.js';
import { replayOneBusAway } from '../fixtures/onebusaway-replay.js';
import { contentText, expectContentParity } from './format-parity.helper.js';

const routeId = '1_102615';
const entry = { id: routeId, shortName: 'E Line', agencyId: '1', type: 3 };
const stop = {
  id: '1_5',
  name: 'Bay *A*',
  code: '5',
  lat: 47,
  lon: -122,
  direction: 'N',
  wheelchairBoarding: 'ACCESSIBLE',
};
let stopsResponse: unknown;
const paths: string[] = [];
const requests = replayOneBusAway(({ pathname }) => {
  paths.push(pathname);
  if (pathname === '/api/where/route/1_102615.json') {
    return { data: { entry, references: { agencies: [] } } };
  }
  return stopsResponse;
});

beforeEach(() => {
  paths.length = 0;
  stopsResponse = undefined;
});

it('gets metadata in one request by default', async () => {
  const result = await runToolContract(getRoute, { routeId });
  expect(result.structuredContent).toMatchObject(entry);
  expect(result.structuredContent).not.toHaveProperty('stopGroupings');
  expect(result.structuredContent).not.toHaveProperty('ungroupedStops');
  expect(paths).toEqual(['/api/where/route/1_102615.json']);
  expectContentParity(result.content, result.structuredContent);
});

it('resolves each grouping without losing order, repeats, direction zero or unknown stops', async () => {
  stopsResponse = {
    data: {
      entry: {
        routeId,
        stopIds: ['1_5', '1_6', '1_x', '1_y'],
        stopGroupings: [
          {
            type: 'direction',
            ordered: true,
            stopGroups: [
              {
                id: '0',
                name: { name: 'Bay A', names: ['Bay A', 'Center'] },
                stopIds: ['1_5', '1_x', '1_5'],
              },
              { id: '1', name: { name: 'North' }, stopIds: ['1_6'] },
            ],
          },
          { type: 'pattern', ordered: false, stopGroups: [{ id: 'p', stopIds: ['1_6'] }] },
          { stopGroups: [] },
        ],
      },
      references: { stops: [stop, { ...stop, id: '1_6', name: 'Center' }] },
    },
  };
  const r = await runToolContract(getRoute, { routeId, includeStops: true });
  expect(paths).toEqual([
    '/api/where/route/1_102615.json',
    '/api/where/stops-for-route/1_102615.json',
  ]);
  expect(requests[1]?.get('includePolylines')).toBe('false');
  expect(r.structuredContent).toMatchObject({
    stopGroupings: [
      {
        type: 'direction',
        ordered: true,
        stopGroups: [
          {
            id: '0',
            directionId: '0',
            names: ['Bay A', 'Center'],
            stops: [stop, { id: '1_x', name: null, lon: null, wheelchairBoarding: null }, stop],
          },
          { id: '1', directionId: '1', names: ['North'], stops: [{ id: '1_6' }] },
        ],
      },
      {
        type: 'pattern',
        ordered: false,
        stopGroups: [{ id: 'p', directionId: null, stops: [{ id: '1_6' }] }],
      },
      { type: null, ordered: null, stopGroups: [] },
    ],
    ungroupedStops: [{ id: '1_y', name: null, lat: null }],
    notice: expect.stringMatching(/2 .*stop/i),
  });
  expectContentParity(r.content, r.structuredContent);
  expect(contentText(r.content)).toContain('Ordered:** unknown');
});

it('retains the ungrouped inventory when the provider supplies no groups', async () => {
  stopsResponse = { data: { entry: { stopIds: ['1_5', '1_5'] }, references: { stops: [stop] } } };
  const r = await runToolContract(getRoute, { routeId, includeStops: true });
  expect(r.structuredContent).toMatchObject({ stopGroupings: [], ungroupedStops: [stop, stop] });
  expect(r.structuredContent).not.toHaveProperty('notice');
  expectContentParity(r.content, r.structuredContent);
});

it.each([
  { code: 500, data: null },
  { data: { entry: { stopGroupings: [{ stopGroups: 'broken' }] } } },
])('fails the requested expansion if stops are unavailable or malformed', async (body) => {
  stopsResponse = body;
  const result = await runToolContract(getRoute, { routeId, includeStops: true });
  expect(requests).toHaveLength(2);
  expect(result.isError).toBe(true);
  expect(result.structuredContent).not.toHaveProperty('shortName');
});
