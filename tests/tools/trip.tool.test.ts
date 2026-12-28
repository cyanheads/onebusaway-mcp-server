/**
 * @fileoverview Tests for get-trip tool.
 * @module tests/tools/trip.tool.test
 */

import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTrip } from '@/mcp-server/tools/definitions/get-trip.tool.js';
import { contentText, expectContentParity } from './format-parity.helper.js';
import { createToolContext } from './tool-context.helper.js';

vi.mock('@/services/onebusaway/onebusaway-service.js', () => ({
  getOneBusAwayService: vi.fn(),
}));

import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const mockService = { getTrip: vi.fn() };

beforeEach(() => {
  vi.mocked(getOneBusAwayService).mockReturnValue(mockService as never);
  vi.clearAllMocks();
});

const NOW_MS = 1748000000000;

/** Seconds from midnight for stop times — GTFS schedule format. */
const SCHED_ARR_1 = 8 * 3600; // 08:00
const SCHED_DEP_1 = 8 * 3600 + 60; // 08:01
const SCHED_ARR_2 = 8 * 3600 + 2 * 60; // 08:02
const SCHED_DEP_2 = 8 * 3600 + 3 * 60; // 08:03

const TRIP_RESULT = {
  currentTime: NOW_MS,
  timezone: 'America/Los_Angeles',
  tripId: 'trip_abc',
  routeId: '1_100259',
  serviceDateMs: 1747983600000,
  routeShortName: '44',
  tripHeadsign: 'Downtown Seattle',
  blockId: '1_block_42',
  status: {
    activeTripId: 'trip_abc',
    status: 'SCHEDULED',
    lastKnownLocation: { lat: 0, lon: 1 },
    lastLocationUpdateTime: NOW_MS - 15_000,
    blockTripSequence: 0,
    phase: 'in_progress',
    predicted: true,
    // High-precision coordinates so a toFixed(5) regression would visibly round them.
    position: { lat: 47.6598765, lon: -122.3151234 },
    scheduleDeviation: 60,
    nextStop: '1_75403',
    closestStop: '1_75400',
    vehicleId: 'bus_1234',
    lastUpdateTime: NOW_MS - 10_000,
  },
  schedule: [
    {
      stopId: '1_75400',
      stopName: 'U-District',
      arrivalTime: SCHED_ARR_1,
      departureTime: SCHED_DEP_1,
      // Fractional so a Math.round regression would be caught (would render 501).
      distanceAlongTripMeters: 500.7,
    },
    {
      stopId: '1_75403',
      stopName: 'University Way',
      arrivalTime: SCHED_ARR_2,
      departureTime: SCHED_DEP_2,
      distanceAlongTripMeters: 1200.4,
    },
  ],
  situations: [],
};

describe('getTrip', () => {
  it('advertises paired trip and service date recovery alongside completed trips', () => {
    const failure = getTrip.errors?.find((entry) => entry.reason === 'trip_not_found');
    expect(getTrip.input.shape.serviceDateMs.description).toContain(
      'check the returned serviceDateMs',
    );
    expect(failure?.recovery).toMatch(
      /tripId.*serviceDateMs.*same arrival or vehicle.*check the returned serviceDateMs.*onebusaway_get_schedule_for_route.*includeStopTimes/,
    );
  });

  it('shows a missing update without manufacturing a clock time', () => {
    const trip = { ...TRIP_RESULT, status: { ...TRIP_RESULT.status, lastUpdateTime: null } };
    expect(contentText(getTrip.format!(trip))).toContain('**Last update:** none');
  });

  it.each([
    ['Invalid/Zone', 1],
    ['UTC', 8_640_000_000_000_001],
  ] as const)(
    'keeps the zone and raw timestamp when local time is unavailable in %s',
    (timezone, lastUpdateTime) => {
      const trip = { ...TRIP_RESULT, timezone, status: { ...TRIP_RESULT.status, lastUpdateTime } };
      expect(contentText(getTrip.format!(trip))).toContain(
        `Local time unavailable in ${timezone} (${lastUpdateTime})`,
      );
    },
  );

  it('keeps the requested schedule and attributes mismatched vehicle status', async () => {
    mockService.getTrip.mockResolvedValue({
      ...TRIP_RESULT,
      status: { ...TRIP_RESULT.status, activeTripId: 'trip_other', blockTripSequence: 2 },
    });
    const result = await runToolContract(getTrip, { tripId: 'trip_abc' } as never);
    expect(result.structuredContent).toMatchObject({
      tripId: 'trip_abc',
      schedule: TRIP_RESULT.schedule,
      status: { activeTripId: 'trip_other', blockTripSequence: 2 },
      notice: 'Vehicle status describes active trip trip_other. The requested trip is trip_abc.',
    });
    // ICU joins date and time with " at " or ", " depending on the runtime.
    const text = contentText(result.content).replaceAll('2025 at ', '2025, ');
    expect(text).toContain(
      '**Current time:** May 23, 2025, 04:33 America/Los_Angeles (1748000000000)',
    );
    expect(text).toContain(
      '**Last update:** May 23, 2025, 04:33 America/Los_Angeles (1747999990000)',
    );
    expect(text).toContain(
      '**Last location update:** May 23, 2025, 04:33 America/Los_Angeles (1747999985000)',
    );
    expect(text).toContain('## Stop Sequence for trip_abc');
    expect(text).toContain('Vehicle status describes active trip trip_other.');
    expect(text).not.toContain('not started');
  });

  it.each([
    ['trip_abc', 0, '**Active trip ID:** trip_abc', '**Block trip sequence:** 0'],
    [null, null, '**Active trip ID:** none', '**Block trip sequence:** none'],
  ])(
    'keeps status identity %s when schedule is omitted',
    async (activeTripId, blockTripSequence, trip, sequence) => {
      mockService.getTrip.mockResolvedValue({
        ...TRIP_RESULT,
        status: { ...TRIP_RESULT.status, activeTripId, blockTripSequence },
        schedule: null,
      });
      const result = await runToolContract(getTrip, { tripId: 'trip_abc', includeSchedule: false });
      expect(mockService.getTrip).toHaveBeenCalledWith(
        { tripId: 'trip_abc', includeSchedule: false },
        expect.anything(),
      );
      expect(result.structuredContent).toMatchObject({
        schedule: null,
        status: { activeTripId, blockTripSequence },
      });
      const text = contentText(result.content);
      expect(text).toContain(trip);
      expect(text).toContain(sequence);
      expect(text).toContain('**Schedule:** none');
    },
  );
  it('returns trip status from service', async () => {
    const ctx = createToolContext(getTrip);
    mockService.getTrip.mockResolvedValue(TRIP_RESULT);
    const input = getTrip.input.parse({ tripId: 'trip_abc' });
    const result = await getTrip.handler(input, ctx);
    expect(result.tripId).toBe('trip_abc');
    expect(result.routeShortName).toBe('44');
    expect(result.status.phase).toBe('in_progress');
  });

  it('passes optional serviceDate when provided', async () => {
    const ctx = createToolContext(getTrip);
    mockService.getTrip.mockResolvedValue(TRIP_RESULT);
    const input = getTrip.input.parse({ tripId: 'trip_abc', serviceDateMs: NOW_MS });
    await getTrip.handler(input, ctx);
    expect(mockService.getTrip).toHaveBeenCalledWith(
      expect.objectContaining({ serviceDate: NOW_MS }),
      ctx,
    );
  });

  it('propagates service errors', async () => {
    const ctx = createToolContext(getTrip);
    mockService.getTrip.mockRejectedValue(new Error('trip not found'));
    const input = getTrip.input.parse({ tripId: 'bad_trip' });
    await expect(getTrip.handler(input, ctx)).rejects.toThrow();
  });

  it('formats trip with tripId, route, and schedule deviation', () => {
    const blocks = getTrip.format!(TRIP_RESULT);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('trip_abc');
    expect(text).toContain('44');
    expect(text).toContain('in_progress');
    expect(text).toContain('**Active trip ID:** trip_abc');
    expect(text).toContain('**Block trip sequence:** 0');
    expect(text).toContain('60');
  });

  it('includes stop sequence in format output', () => {
    const text = (getTrip.format!(TRIP_RESULT)[0] as { text: string }).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('University Way');
  });

  it('formats trip with null schedule (includeSchedule=false)', () => {
    const noSchedule = { ...TRIP_RESULT, schedule: null };
    const text = (getTrip.format!(noSchedule)[0] as { text: string }).text;
    expect(text).toContain('trip_abc');
    // should not crash without schedule block
    expect(text).not.toContain('Stop Sequence');
  });

  it('formats on-time deviation as "on time"', () => {
    const onTime = { ...TRIP_RESULT, status: { ...TRIP_RESULT.status, scheduleDeviation: 0 } };
    const text = (getTrip.format!(onTime)[0] as { text: string }).text;
    expect(text).toContain('on time');
  });

  it('formats early deviation', () => {
    const early = { ...TRIP_RESULT, status: { ...TRIP_RESULT.status, scheduleDeviation: -120 } };
    const text = (getTrip.format!(early)[0] as { text: string }).text;
    expect(text).toContain('early');
  });

  it('renders position and stop distances at exact precision, not rounded', () => {
    const text = (getTrip.format!(TRIP_RESULT)[0] as { text: string }).text;
    // toFixed(5) would round the coordinates; Math.round would turn 500.7 into 501.
    expect(text).toContain('47.6598765');
    expect(text).toContain('-122.3151234');
    expect(text).toContain('500.7');
    expect(text).toContain('1200.4');
  });

  it('has full content[]/structuredContent value parity', () => {
    expectContentParity(getTrip.format!(TRIP_RESULT), TRIP_RESULT);
  });
});
