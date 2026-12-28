/**
 * @fileoverview Tests for get-vehicles tool.
 * @module tests/tools/vehicles.tool.test
 */

import { getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getVehicles } from '@/mcp-server/tools/definitions/get-vehicles.tool.js';
import { contentText, expectContentParity } from './format-parity.helper.js';
import { createToolContext } from './tool-context.helper.js';

vi.mock('@/services/onebusaway/onebusaway-service.js', () => ({
  getOneBusAwayService: vi.fn(),
}));

import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const mockService = { getVehicles: vi.fn() };

beforeEach(() => {
  vi.mocked(getOneBusAwayService).mockReturnValue(mockService as never);
  vi.clearAllMocks();
});

const NOW_MS = 1748000000000;

const VEHICLE_FIXTURE = {
  vehicleId: 'bus_1234',
  tripId: 'trip_abc',
  routeId: '1_100259',
  routeShortName: '44',
  tripHeadsign: 'Downtown Seattle',
  position: { lat: 47.6591234, lon: -122.3151234 },
  lastUpdateTime: NOW_MS,
  lastLocationUpdateTime: NOW_MS - 1000,
  serviceDateMs: 1747983600000,
  status: 'SCHEDULED',
  phase: 'in_progress',
  scheduleDeviation: 60,
  orientation: 270,
  nextStop: '1_75403',
  predicted: true,
};

describe('getVehicles', () => {
  it.each([
    [{ routeId: '\r\n \t' }, {}],
    [{ vehicleId: '\t', routeId: ' r ' }, { routeId: ' r ' }],
    [
      { vehicleId: ' 1_8253 ', routeId: ' ', onTripOnly: true },
      { vehicleId: ' 1_8253 ', onTripOnly: true },
    ],
  ] as const)(
    'omits only blank selectors from requests and echoes for %j',
    async (filters, expected) => {
      mockService.getVehicles.mockResolvedValue({
        currentTime: NOW_MS,
        timezone: 'UTC',
        omittedWithoutPosition: 0,
        limitExceeded: false,
        vehicles: [],
      });
      const result = await runToolContract(getVehicles, { agencyId: '1', ...filters });
      expect(mockService.getVehicles).toHaveBeenCalledWith(
        { agencyId: '1', ...expected },
        expect.anything(),
      );
      expect(result.structuredContent).toMatchObject({ agencyId: '1', ...expected });
      for (const field of ['vehicleId', 'routeId']) {
        if (!Object.hasOwn(expected, field))
          expect(result.structuredContent).not.toHaveProperty(field);
      }
    },
  );

  it('counts tripless matches across pages and suggests onTripOnly where relevant', async () => {
    mockService.getVehicles.mockResolvedValue({
      currentTime: NOW_MS,
      timezone: 'UTC',
      omittedWithoutPosition: 0,
      limitExceeded: false,
      vehicles: [
        VEHICLE_FIXTURE,
        ...['c', 'd'].map((vehicleId) => ({ ...VEHICLE_FIXTURE, vehicleId, tripId: null })),
      ],
    });
    for (const offset of [0, 1, 2, 3]) {
      const page = await runToolContract(getVehicles, { agencyId: '1', offset, limit: 1 });
      expect(page.structuredContent).toMatchObject({
        total: 3,
        notice: expect.stringContaining('2 of 3'),
      });
      const text = contentText(page.content);
      expect(text).toContain('2 of 3');
      expect(text.includes('onTripOnly')).toBe(offset === 1 || offset === 2);
      expect(text).not.toMatch(/active vehicles/i);
    }
  });
  it('pages in vehicle ID order without erasing upstream cuts or agency omissions', async () => {
    mockService.getVehicles.mockResolvedValue({
      currentTime: NOW_MS,
      timezone: 'UTC',
      omittedWithoutPosition: 3,
      omittedWithoutPositionOnRoute: 2,
      limitExceeded: true,
      vehicles: ['c', 'a', 'b'].map((vehicleId) => ({ ...VEHICLE_FIXTURE, vehicleId })),
    });
    const result = await runToolContract(getVehicles, {
      agencyId: '1',
      routeId: '1_100259',
      limit: 1,
      offset: 1,
    });
    expect(mockService.getVehicles).toHaveBeenCalledTimes(1);
    expect(result.structuredContent).toMatchObject({
      count: 1,
      total: 3,
      nextOffset: 2,
      vehicles: [{ vehicleId: 'b' }],
      omittedWithoutPosition: 3,
      omittedWithoutPositionOnRoute: 2,
      limitExceeded: true,
    });
    const text = contentText(result.content);
    expect(text).toContain('**nextOffset:** 2');
    expect(text).toContain('**Total matches:** 3');
    expect(text).toContain('## Vehicle b');
    expect(text).toContain('fresh snapshot');
    expect(text).toContain('cannot recover');
    expect(text).toContain('3 agency records omitted');
  });

  it('keeps final, exhausted and clamped pages distinct', async () => {
    mockService.getVehicles.mockResolvedValue({
      currentTime: NOW_MS,
      timezone: 'UTC',
      omittedWithoutPosition: 0,
      limitExceeded: false,
      vehicles: [VEHICLE_FIXTURE],
    });
    const last = await runToolContract(getVehicles, { agencyId: '1', limit: 2500, offset: 0 });
    expect(last.structuredContent).toMatchObject({ count: 1, total: 1 });
    expect(last.structuredContent).not.toHaveProperty('nextOffset');
    expect(last.structuredContent).not.toHaveProperty('notice');
    const past = await runToolContract(getVehicles, { agencyId: '1', limit: 2501, offset: 2 });
    expect(past.structuredContent).toMatchObject({
      vehicles: [],
      count: 0,
      total: 1,
      notice: expect.stringMatching(/reduced from 2501 to 2500.*exhausted/),
    });
    expect(contentText(past.content)).not.toMatch(/no active|not be running/i);
  });

  it('defaults to the first hundred matches', async () => {
    mockService.getVehicles.mockResolvedValue({
      currentTime: NOW_MS,
      timezone: 'UTC',
      omittedWithoutPosition: 0,
      limitExceeded: false,
      vehicles: Array.from({ length: 101 }, (_, i) => ({
        ...VEHICLE_FIXTURE,
        vehicleId: String(i),
      })),
    });
    const result = await runToolContract(getVehicles, { agencyId: '1' });
    expect(result.structuredContent).toMatchObject({
      count: 100,
      total: 101,
      nextOffset: 100,
      notice: expect.stringContaining('fresh snapshot'),
    });
  });

  it.each([{ limit: 0 }, { limit: 1.1 }, { offset: -1 }, { offset: 0.5 }])(
    'rejects invalid page input %j before dispatch',
    async (fields) => {
      const result = await runToolContract(getVehicles, { agencyId: '1', ...fields });
      expect(result.isError).toBe(true);
      expect(mockService.getVehicles).not.toHaveBeenCalled();
    },
  );

  it('scopes empty route guidance to the requested vehicle agency', async () => {
    mockService.getVehicles.mockResolvedValue({
      currentTime: NOW_MS,
      timezone: 'UTC',
      vehicles: [],
      limitExceeded: false,
      omittedWithoutPosition: 0,
    });
    const result = await runToolContract(getVehicles, { agencyId: '1', routeId: '40_100479' });
    expect(mockService.getVehicles).toHaveBeenCalledWith(
      { agencyId: '1', routeId: '40_100479' },
      expect.anything(),
    );
    expect(result.structuredContent).toMatchObject({
      vehicles: [],
      notice: 'No vehicles with coordinates matched within vehicle agency 1.',
    });
    expect(contentText(result.content)).toContain('within vehicle agency 1');
    expect(contentText(result.content)).not.toMatch(/route may not be currently running/);
  });
  it('renders east-based orientation without converting its value', () => {
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 1,
        omittedWithoutPosition: 0,
        vehicles: [{ ...VEHICLE_FIXTURE, orientation: 90 }],
        limitExceeded: false,
      })[0] as { text: string }
    ).text;
    expect(text).toContain('**Orientation (0=east, counter-clockwise):** 90°');
  });
  it('keeps omission, overflow and empty notices together', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      vehicles: [],
      limitExceeded: true,
      omittedWithoutPosition: 4,
      omittedWithoutPositionOnRoute: 2,
    });
    const result = await getVehicles.handler(
      getVehicles.input.parse({ agencyId: '1', routeId: '40_100479' }),
      ctx,
    );
    expect(result).toMatchObject({ omittedWithoutPosition: 4, omittedWithoutPositionOnRoute: 2 });
    expect(getEnrichment(ctx).notice).toMatch(
      /without position.*truncated.*No vehicles with coordinates.*without coordinates matched route 40_100479/s,
    );
  });
  it('returns positioned vehicles with limitExceeded flag', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      vehicles: [VEHICLE_FIXTURE],
      omittedWithoutPosition: 0,
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1' });
    const result = await getVehicles.handler(input, ctx);
    expect(result.vehicles).toHaveLength(1);
    expect(result.vehicles[0]!.vehicleId).toBe('bus_1234');
    expect(result.limitExceeded).toBe(false);
  });

  it('enriches with agencyId and count', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      vehicles: [VEHICLE_FIXTURE],
      omittedWithoutPosition: 0,
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1' });
    await getVehicles.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.agencyId).toBe('1');
    expect(enrichment.count).toBe(1);
    expect(enrichment.notice).toBeUndefined();
  });

  it('enriches with routeId when filter provided', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      vehicles: [VEHICLE_FIXTURE],
      omittedWithoutPosition: 0,
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1', routeId: '1_100259' });
    await getVehicles.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.routeId).toBe('1_100259');
  });

  it('enriches with notice when no vehicles found', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      total: 0,
      omittedWithoutPosition: 0,
      vehicles: [],
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1' });
    await getVehicles.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.count).toBe(0);
    expect(enrichment.notice).toMatch(/no vehicles with coordinates/i);
  });

  it('enriches with truncation notice when limitExceeded', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      total: 1,
      omittedWithoutPosition: 0,
      vehicles: [VEHICLE_FIXTURE],
      limitExceeded: true,
    });
    const input = getVehicles.input.parse({ agencyId: '1' });
    await getVehicles.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toMatch(/truncated/i);
  });

  it('passes optional routeId to service', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      total: 0,
      omittedWithoutPosition: 0,
      vehicles: [],
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1', routeId: '1_100259' });
    await getVehicles.handler(input, ctx);
    expect(mockService.getVehicles).toHaveBeenCalledWith(
      expect.objectContaining({ routeId: '1_100259' }),
      ctx,
    );
  });

  it('omits empty routeId from service call', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockResolvedValue({
      total: 0,
      omittedWithoutPosition: 0,
      vehicles: [],
      limitExceeded: false,
    });
    const input = getVehicles.input.parse({ agencyId: '1', routeId: '' });
    await getVehicles.handler(input, ctx);
    expect(mockService.getVehicles).toHaveBeenCalledWith(
      expect.not.objectContaining({ routeId: expect.anything() }),
      ctx,
    );
  });

  it('propagates service errors', async () => {
    const ctx = createToolContext(getVehicles);
    mockService.getVehicles.mockRejectedValue(new Error('agency not found'));
    const input = getVehicles.input.parse({ agencyId: 'bad' });
    await expect(getVehicles.handler(input, ctx)).rejects.toThrow();
  });

  it('formats vehicles with ID, route, and exact position', () => {
    const output = {
      currentTime: NOW_MS,
      timezone: 'UTC',
      total: 1,
      omittedWithoutPosition: 0,
      vehicles: [VEHICLE_FIXTURE],
      limitExceeded: false,
    };
    const blocks = getVehicles.format!(output);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('bus_1234');
    expect(text).toContain('44');
    expect(text).toContain('trip_abc');
    expect(text).toContain('1_100259');
    // position must appear at exact precision, not toFixed(5)-rounded
    expect(text).toContain('47.6591234');
    expect(text).toContain('-122.3151234');
    // last update shown with human-readable time AND raw ms for format parity
    expect(text).toContain('**Vehicles:** 1');
    expect(text).toContain('**Last update:** May 23, 2025');
    expect(text).toContain(NOW_MS.toString());
    expectContentParity(blocks, output);
  });

  it('formats late deviation', () => {
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 1,
        omittedWithoutPosition: 0,
        vehicles: [VEHICLE_FIXTURE],
        limitExceeded: false,
      })[0] as {
        text: string;
      }
    ).text;
    expect(text).toContain('late');
  });

  it('formats on-time deviation', () => {
    const onTime = { ...VEHICLE_FIXTURE, scheduleDeviation: 0 };
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 1,
        omittedWithoutPosition: 0,
        vehicles: [onTime],
        limitExceeded: false,
      })[0] as { text: string }
    ).text;
    expect(text).toContain('on time');
  });

  it('formats empty vehicle list', () => {
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 0,
        omittedWithoutPosition: 0,
        vehicles: [],
        limitExceeded: false,
      })[0] as {
        text: string;
      }
    ).text;
    expect(text).toMatch(/no vehicles with coordinates/i);
  });

  it('shows truncation notice in format when limitExceeded', () => {
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 1,
        omittedWithoutPosition: 0,
        vehicles: [VEHICLE_FIXTURE],
        limitExceeded: true,
      })[0] as {
        text: string;
      }
    ).text;
    expect(text).toMatch(/truncated/i);
  });

  it('renders null vehicle fields as explicit "none", never omitted or "null"', () => {
    const sparse = {
      ...VEHICLE_FIXTURE,
      routeId: null,
      tripId: null,
      routeShortName: null,
      tripHeadsign: null,
      scheduleDeviation: null,
      orientation: null,
      nextStop: null,
    };
    const text = (
      getVehicles.format!({
        currentTime: NOW_MS,
        timezone: 'UTC',
        total: 1,
        omittedWithoutPosition: 0,
        vehicles: [sparse],
        limitExceeded: false,
      })[0] as { text: string }
    ).text;
    expect(text).toContain('bus_1234');
    // Every absent field is explicit — no dropped line, no "null"/"undefined".
    expect(text).toContain('**Route:** none');
    expect(text).toContain('**Route ID:** none');
    expect(text).toContain('**Trip ID:** none');
    expect(text).toContain('**Schedule deviation:** none');
    expect(text).toContain('**Orientation (0=east, counter-clockwise):** none');
    expect(text).toContain('**Next stop:** none');
    expect(text).not.toContain('null');
    expect(text).not.toContain('undefined');
  });
});
