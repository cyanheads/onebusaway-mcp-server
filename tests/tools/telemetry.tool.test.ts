/**
 * @fileoverview Replay OneBusAway responses through the service, mapper and both tool surfaces.
 * @module tests/tools/telemetry.tool.test
 */

import { z } from '@cyanheads/mcp-ts-core';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getArrivals } from '@/mcp-server/tools/definitions/get-arrivals.tool.js';
import { getStopContext } from '@/mcp-server/tools/definitions/get-stop-context.tool.js';
import { getTrip } from '@/mcp-server/tools/definitions/get-trip.tool.js';
import { getVehicles } from '@/mcp-server/tools/definitions/get-vehicles.tool.js';
import {
  disposeOneBusAwayService,
  initOneBusAwayService,
} from '@/services/onebusaway/onebusaway-service.js';
import { contentText } from './format-parity.helper.js';

const upstream = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('onebusaway-sdk', () => ({
  default: class {
    arrivalAndDeparture = { list: upstream };
    vehiclesForAgency = { list: upstream };
    tripDetails = { retrieve: upstream };
  },
}));
beforeEach(() => {
  initOneBusAwayService({
    apiKey: 'TEST',
    baseUrl: 'https://transit.example',
    rateLimitRequests: 20,
    rateLimitWindowMs: 60_000,
    rateLimitMaxWaitMs: 1000,
  });
});
afterEach(() => {
  disposeOneBusAwayService();
  upstream.mockReset();
});

const references = { routes: [], trips: [], stops: [], situations: [], agencies: [] };
const arrival = {
  routeId: '1_r',
  tripId: '1_a',
  tripHeadsign: 'North',
  numberOfStopsAway: 0,
  predicted: true,
  predictedArrivalTime: 85000,
  scheduledArrivalTime: 90000,
  scheduledDepartureTime: 120000,
  predictedDepartureTime: 115000,
  serviceDate: 0,
  stopSequence: 0,
  arrivalEnabled: false,
  departureEnabled: true,
  tripStatus: {
    activeTripId: '1_b',
    serviceDate: 86400000,
    status: 'CANCELED',
    predicted: false,
    scheduleDeviation: 0,
    position: { lat: 0, lon: 1 },
    lastLocationUpdateTime: 0,
  },
};
function respond(data: object) {
  upstream.mockResolvedValueOnce({ code: 200, currentTime: 80000, data: { ...data, references } });
}

it('preserves a predicted arrival at the first stop even when the active trip differs', async () => {
  respond({ entry: { arrivalsAndDepartures: [arrival] } });
  const result = await runToolContract(getArrivals, {
    stopId: '1_stop',
    minutesBefore: 5,
    minutesAfter: 35,
  });
  expect(result.structuredContent).toMatchObject({
    arrivals: [{ tripId: '1_a', predictedArrivalTime: 85000, vehiclePosition: { lat: 0, lon: 1 } }],
  });
  expect(contentText(result.content)).toContain('(85000)');
  expect(contentText(result.content)).toContain('**Current time:** 00:01 UTC (80000)');
  expect(upstream).toHaveBeenCalledTimes(1);
});

it('keeps stop visits and departure times distinct from active-trip predictions', async () => {
  respond({
    entry: {
      arrivalsAndDepartures: [
        arrival,
        {
          ...arrival,
          stopSequence: 1,
          status: 'DIVERTED',
          predictedDepartureTime: 0,
          arrivalEnabled: true,
          departureEnabled: true,
        },
        {
          ...arrival,
          stopSequence: 3,
          arrivalEnabled: true,
          departureEnabled: false,
          predictedDepartureTime: 1797235199000,
        },
      ],
    },
  });
  const result = await runToolContract(getArrivals, {
    stopId: '1_stop',
    minutesBefore: 5,
    minutesAfter: 35,
  });
  expect(result.structuredContent).toMatchObject({
    arrivals: [
      {
        serviceDateMs: 0,
        stopSequence: 0,
        arrivalEnabled: false,
        departureEnabled: true,
        scheduledDepartureTime: 120000,
        predictedDepartureTime: 115000,
        scheduleDeviation: null,
        status: null,
        lastLocationUpdateTime: null,
        lastKnownLocation: null,
      },
      { stopSequence: 1, status: 'DIVERTED', predictedDepartureTime: null },
      { serviceDateMs: 0, stopSequence: 3, departureEnabled: false, predictedDepartureTime: null },
    ],
  });
  const text = contentText(result.content);
  expect(text).toContain('DIVERTED');
  expect(text).toContain('Trip starts at this stop');
  expect(text).toContain('Trip ends at this stop');
  expect(text).toContain('(115000)');
  expect(text).toContain('(120000)');
  expect(text).toContain('**Stop sequence:** 0');
  expect(text).not.toMatch(/GPS|1797235199000|CANCELED|on time/);
});

it('uses the service-day date to find a repeated stop after midnight', async () => {
  respond({
    entry: {
      arrivalsAndDepartures: [
        {
          ...arrival,
          serviceDate: 86400000,
          stopSequence: 2,
          arrivalEnabled: true,
          predicted: false,
          scheduledArrivalTime: 173400000,
          scheduledDepartureTime: 173430000,
        },
      ],
    },
  });
  const visits = await runToolContract(getArrivals, {
    stopId: '1_stop',
    minutesBefore: 5,
    minutesAfter: 35,
  });
  const [visit] = getArrivals.output.parse(visits.structuredContent).arrivals;
  expect(visit).toMatchObject({
    stopSequence: 2,
    serviceDateMs: 86400000,
    scheduledDepartureTime: 173430000,
  });
  if (!visit || visit.serviceDateMs === null || visit.stopSequence === null)
    throw new Error('Missing trip occurrence');
  respond({
    entry: {
      tripId: '1_a',
      serviceDate: 86400000,
      schedule: {
        stopTimes: [
          { stopId: '1_stop', arrivalTime: 86000, departureTime: 86030, distanceAlongTrip: 0 },
          { stopId: '1_mid', arrivalTime: 86500, departureTime: 86530, distanceAlongTrip: 100 },
          { stopId: '1_stop', arrivalTime: 87000, departureTime: 87030, distanceAlongTrip: 200 },
        ],
      },
    },
  });
  const trip = await runToolContract(getTrip, {
    tripId: visit.tripId,
    serviceDateMs: visit.serviceDateMs,
    includeSchedule: true,
  });
  expect(upstream).toHaveBeenLastCalledWith('1_a', {
    serviceDate: 86400000,
    includeSchedule: true,
  });
  expect(getTrip.output.parse(trip.structuredContent).schedule?.[visit.stopSequence]).toMatchObject(
    { stopId: '1_stop', departureTime: 87030 },
  );
  expect(contentText(trip.content)).toContain('24:10 [87030s]');
});

it.each(['CANCELED', 'cancelled'])(
  'shows %s on stop context without losing reported positions',
  async (status) => {
    respond({
      entry: {
        arrivalsAndDepartures: [
          {
            ...arrival,
            status,
            predicted: false,
            tripStatus: {
              predicted: true,
              scheduleDeviation: 0,
              lastKnownLocation: { lat: 0, lon: 0 },
              lastLocationUpdateTime: 45678,
              status: 'SCHEDULED',
            },
          },
        ],
      },
    });
    const result = await runToolContract(getStopContext, {
      stopId: '1_stop',
      minutesBefore: 5,
      minutesAfter: 35,
    });
    expect(result.structuredContent).toMatchObject({
      arrivals: [
        {
          status,
          scheduleDeviation: 0,
          predictedDepartureTime: null,
          lastKnownLocation: { lat: 0, lon: 0 },
          lastLocationUpdateTime: 45678,
        },
      ],
    });
    const text = contentText(result.content);
    expect(text).toContain(status);
    expect(text).toContain('Trip canceled');
    expect(text).toContain('on time (0s)');
    expect(text).toContain('45678');
    expect(text).not.toContain('**Arrives:**');
  },
);

it.each([
  {},
  { status: null },
  { status: { predicted: false, lastUpdateTime: 0, scheduleDeviation: 0 } },
  { status: { predicted: true, lastKnownLocation: { lat: 1 } } },
])('keeps missing trip telemetry unavailable for %j', async (entry) => {
  respond({ entry });
  const result = await runToolContract(getTrip, { tripId: '1_a', includeSchedule: false });
  expect(result.structuredContent).toMatchObject({
    status: {
      scheduleDeviation: null,
      lastUpdateTime: null,
      lastKnownLocation: null,
      status: null,
    },
  });
  expect(contentText(result.content)).not.toMatch(/on time|00:00 UTC/);
});

it('attributes cancellation and the last location to the active trip only', async () => {
  respond({
    entry: {
      serviceDate: 0,
      status: {
        activeTripId: '1_b',
        status: 'CANCELED',
        predicted: true,
        scheduleDeviation: 0,
        lastUpdateTime: 56789,
        lastKnownLocation: { lat: 0, lon: 1 },
        lastLocationUpdateTime: 45678,
      },
    },
  });
  const result = await runToolContract(getTrip, {
    tripId: '1_a',
    includeSchedule: false,
    serviceDateMs: 0,
  });
  expect(result.structuredContent).toMatchObject({
    currentTime: 80000,
    serviceDateMs: 0,
    status: {
      activeTripId: '1_b',
      status: 'CANCELED',
      lastUpdateTime: 56789,
      lastLocationUpdateTime: 45678,
      lastKnownLocation: { lat: 0, lon: 1 },
      scheduleDeviation: 0,
    },
  });
  const text = contentText(result.content).replaceAll('1970 at ', '1970, ');
  expect(text).toContain('**Current time:** Jan 1, 1970, 00:01 UTC (80000)');
  expect(text).toContain('Vehicle status describes active trip 1_b');
  expect(text).toContain('CANCELED');
  expect(text).toContain('45678');
});

it('uses only vehicle status and location time, and the date of an identified active trip', async () => {
  const base = {
    location: { lat: 0, lon: 0 },
    tripId: 'fallback',
    lastUpdateTime: 789,
    status: 'UNFAMILIAR',
  };
  respond({
    list: [
      {
        ...base,
        vehicleId: 'a',
        lastLocationUpdateTime: 456,
        tripStatus: { ...arrival.tripStatus, serviceDate: 0 },
      },
      {
        ...base,
        vehicleId: 'b',
        status: 'CANCELED',
        lastLocationUpdateTime: 0,
        tripStatus: { serviceDate: 111, lastLocationUpdateTime: 999 },
      },
    ],
  });
  const result = await runToolContract(getVehicles, { agencyId: '1', limit: 100, offset: 0 });
  expect(result.structuredContent).toMatchObject({
    currentTime: 80000,
    vehicles: [
      {
        tripId: '1_b',
        status: 'UNFAMILIAR',
        serviceDateMs: 0,
        lastLocationUpdateTime: 456,
        scheduleDeviation: null,
      },
      { tripId: 'fallback', status: 'CANCELED', serviceDateMs: null, lastLocationUpdateTime: null },
    ],
  });
  const text = contentText(result.content).replaceAll('1970 at ', '1970, ');
  expect(text).toContain('UNFAMILIAR');
  expect(text).toContain('**Current time:** Jan 1, 1970, 00:01 UTC (80000)');
  expect(text).toContain('**Last update:** Jan 1, 1970, 00:00 UTC (789)');
  expect(text).toContain('**Last location update:** Jan 1, 1970, 00:00 UTC (456)');
  expect(text).toContain('CANCELED');
  expect(text).toContain('456');
  expect(text).not.toContain('999');
});

const withNotice = z.object({ notice: z.string() });

it.each([
  [[], true],
  [[{ id: '2' }], true],
  [[{ id: '1' }], false],
] as const)(
  'checks the requested agency reference in an empty snapshot with %j',
  async (agencies, unknown) => {
    upstream.mockResolvedValueOnce({ data: { list: [], references: { ...references, agencies } } });
    const result = await runToolContract(getVehicles, { agencyId: '1' });
    expect(result.structuredContent).toMatchObject({ currentTime: null, vehicles: [] });
    for (const text of [
      contentText(result.content),
      withNotice.parse(result.structuredContent).notice,
    ]) {
      expect(text.includes('onebusaway_list_agencies')).toBe(unknown);
      expect(text).toContain('No vehicles with coordinates');
      expect(text).not.toMatch(/active vehicles/i);
    }
  },
);

const coach = { location: { lat: 0, lon: 0 }, lastUpdateTime: 456 };
const snapshot = {
  currentTime: 80000,
  data: {
    references: {
      ...references,
      trips: [
        { id: 'a', routeId: '40_1' },
        { id: 'b', routeId: '40_2' },
      ],
    },
    limitExceeded: true,
    list: [
      { ...coach, vehicleId: '1_8253' },
      { ...coach, vehicleId: '1_2', tripId: 'a', tripStatus: { activeTripId: 'missing' } },
      { ...coach, vehicleId: '1_1', tripId: 'a' },
      { vehicleId: '1_3', tripId: 'a' },
      { vehicleId: '1_4', tripId: 'b' },
    ],
  },
};

it.each([
  [{ routeId: '1' }, 'onebusaway_list_routes_for_agency'],
  [{ routeId: '40_2' }, 'without coordinates'],
  [{ routeId: '40_2', vehicleId: '1_1' }, 'excluded'],
  [{ vehicleId: '1_8253', onTripOnly: true }, 'excluded'],
  [{ vehicleId: '1_2', routeId: '40_1' }, 'excluded'],
  [{ vehicleId: '1_3', routeId: '40_1', onTripOnly: true }, 'without coordinates'],
  [{ vehicleId: '1_0' }, 'agency prefix'],
] as const)(
  'explains empty vehicle selections %j without losing snapshot evidence',
  async (filters, hint) => {
    upstream.mockResolvedValueOnce(snapshot);
    const result = await runToolContract(getVehicles, { agencyId: '1', ...filters });
    expect(result.structuredContent).toMatchObject({
      ...filters,
      total: 0,
      omittedWithoutPosition: 2,
      limitExceeded: true,
    });
    for (const text of [
      contentText(result.content),
      withNotice.parse(result.structuredContent).notice,
    ]) {
      expect(text).toContain(hint);
      expect(text).toContain('truncated upstream');
      expect(text).not.toMatch(/exhausted|onebusaway_list_agencies/);
      if (hint !== 'onebusaway_list_routes_for_agency')
        expect(text).not.toContain('onebusaway_list_routes_for_agency');
    }
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);

it.each([
  [{ vehicleId: '1_8253' }, '1_8253', null, 1],
  [{ onTripOnly: true }, '1_1', 'a', 2],
  [{ onTripOnly: true, offset: 1 }, '1_2', 'missing', 2],
  [{ routeId: '40_1', vehicleId: '1_1', onTripOnly: true }, '1_1', 'a', 1],
] as const)(
  'combines %j before paging and keeps unreferenced trip IDs',
  async (filters, vehicleId, tripId, total) => {
    upstream.mockResolvedValueOnce(snapshot);
    const result = await runToolContract(getVehicles, { agencyId: '1', ...filters, limit: 1 });
    expect(result.structuredContent).toMatchObject({
      vehicles: [{ vehicleId, tripId }],
      total,
      omittedWithoutPosition: 2,
    });
    const text = contentText(result.content);
    expect(text).toContain(`## Vehicle ${vehicleId}`);
    expect(text).toContain(`**Trip ID:** ${tripId ?? 'none'}`);
    if ('routeId' in filters) {
      expect(result.structuredContent).toMatchObject({
        ...filters,
        omittedWithoutPositionOnRoute: 1,
      });
      expect(text).toContain('**Omitted without position (route):** 1');
      expect(text).toContain('**onTripOnly:** true');
      expect(text).toContain('**vehicleId:** `1_1`');
    }
    if (total === 2 && !('offset' in filters))
      expect(result.structuredContent).toMatchObject({ nextOffset: 1 });
    else expect(result.structuredContent).not.toHaveProperty('nextOffset');
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);
