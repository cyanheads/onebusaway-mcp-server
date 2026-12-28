/**
 * @fileoverview Tests for stop-related tools: find-stops, get-stop, search-stops.
 * @module tests/tools/stops.tool.test
 */

import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { getEnrichment, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { findStops } from '@/mcp-server/tools/definitions/find-stops.tool.js';
import { getStop } from '@/mcp-server/tools/definitions/get-stop.tool.js';
import { searchStops } from '@/mcp-server/tools/definitions/search-stops.tool.js';
import { expectContentParity } from './format-parity.helper.js';
import { createToolContext } from './tool-context.helper.js';

vi.mock('@/services/onebusaway/onebusaway-service.js', () => ({
  getOneBusAwayService: vi.fn(),
}));

import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const mockService = {
  findStops: vi.fn(),
  getStop: vi.fn(),
  searchStops: vi.fn(),
};

beforeEach(() => {
  vi.mocked(getOneBusAwayService).mockReturnValue(mockService as never);
  vi.clearAllMocks();
});

const STOP_FIXTURE = {
  id: '1_75403',
  code: '75403',
  name: 'University Way NE & NE 42nd St',
  lat: 47.6586,
  lon: -122.3146,
  direction: 'N',
  routeIds: ['1_100259', '1_100262'],
  routes: [{ id: '1_100259', shortName: '44', agencyId: '1' }],
  wheelchairBoarding: 'ACCESSIBLE' as const,
};

// ---- findStops ----

describe('findStops', () => {
  it('does not claim a closest code match for a blank filter outside the square', async () => {
    mockService.findStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: false });
    const result = await runToolContract(findStops, { lat: 47.6, lon: -122.3, query: '\t ' });
    expect(result.structuredContent).toMatchObject({ count: 1 });
    expect(result.structuredContent).not.toHaveProperty('notice');
    expect(JSON.stringify(result.content)).not.toContain('closest code match');
  });
  it('reports the applied radius and retains the cap on an empty result', async () => {
    mockService.findStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const result = await runToolContract(findStops, {
      lat: 47.6,
      lon: -122.3,
      radius: 1601,
    } as never);
    expect(mockService.findStops).toHaveBeenCalledWith(
      { lat: 47.6, lon: -122.3, radius: 1600, maxCount: 100 },
      expect.anything(),
    );
    expect(result.structuredContent).toMatchObject({
      notice: expect.stringContaining('radius was reduced from 1601 to 1600.'),
    });
    expect(result.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ text: expect.stringContaining('within 1600m') }),
      ]),
    );
  });
  it('returns nearby stops with limitExceeded', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6586, lon: -122.3146 });
    const result = await findStops.handler(input, ctx);
    expect(result.stops).toHaveLength(1);
    expect(result.stops[0]!.id).toBe('1_75403');
    expect(result.limitExceeded).toBe(false);
  });

  it('enriches with count and no notice for successful results', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6586, lon: -122.3146 });
    await findStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.count).toBe(1);
    expect(enrichment.notice).toBeUndefined();
  });

  it('enriches with notice when no stops found', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6, lon: -122.3 });
    await findStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.count).toBe(0);
    expect(enrichment.notice).toMatch(/no stops/i);
  });

  it('enriches with notice when limitExceeded', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: true });
    const input = findStops.input.parse({ lat: 47.6, lon: -122.3 });
    await findStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toMatch(/truncated/i);
  });

  it('echoes query in enrichment when filter provided', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6, lon: -122.3, query: '75403' });
    await findStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.query).toBe('75403');
  });

  it('passes query filter to service when provided', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6, lon: -122.3, query: '75403' });
    await findStops.handler(input, ctx);
    expect(mockService.findStops).toHaveBeenCalledWith(
      expect.objectContaining({ query: '75403' }),
      ctx,
    );
  });

  it('omits empty query string from service call', async () => {
    const ctx = createToolContext(findStops);
    mockService.findStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = findStops.input.parse({ lat: 47.6, lon: -122.3, query: '' });
    await findStops.handler(input, ctx);
    expect(mockService.findStops).toHaveBeenCalledWith(
      expect.not.objectContaining({ query: expect.anything() }),
      ctx,
    );
  });

  it('formats stops with ID and wheelchair status', () => {
    const output = { stops: [{ ...STOP_FIXTURE, distanceMeters: 0 }], limitExceeded: false };
    const blocks = findStops.format!(output);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('75403');
    expect(text).toContain('ACCESSIBLE');
    expect(text).toContain('1_100259');
  });

  it('shows truncation notice when limitExceeded', () => {
    const output = { stops: [{ ...STOP_FIXTURE, distanceMeters: 0 }], limitExceeded: true };
    const text = (findStops.format!(output)[0] as { text: string }).text;
    expect(text).toMatch(/truncated|narrow/i);
  });

  it('renders coordinates at exact precision with full content parity', () => {
    const output = {
      stops: [{ ...STOP_FIXTURE, distanceMeters: 0, lat: 47.6586012, lon: -122.3146987 }],
      limitExceeded: false,
    };
    const content = findStops.format!(output);
    const text = (content[0] as { text: string }).text;
    // toFixed(6) would have truncated these to 47.658601 / -122.314699.
    expect(text).toContain('47.6586012');
    expect(text).toContain('-122.3146987');
    expectContentParity(content, output);
  });
});

// ---- getStop ----

describe('getStop', () => {
  it('preserves available route summaries and every route ID with blank code and direction', async () => {
    mockService.getStop.mockResolvedValue({ ...STOP_FIXTURE, code: '', direction: '' });
    const result = await runToolContract(getStop, { stopId: '1_75403' });
    expect(result.structuredContent).toMatchObject({
      routeIds: ['1_100259', '1_100262'],
      routes: [{ id: '1_100259', shortName: '44', agencyId: '1' }],
      code: '',
      direction: '',
    });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain('**Code:** none');
    expect(text).toContain('**Direction:** none');
    expect(text).toContain('44 (ID: 1_100259, agency: 1)');
    expect(text).toContain('1_100262');
  });
  it('returns stop details', async () => {
    const ctx = createToolContext(getStop);
    mockService.getStop.mockResolvedValue(STOP_FIXTURE);
    const input = getStop.input.parse({ stopId: '1_75403' });
    const result = await getStop.handler(input, ctx);
    expect(result).toMatchObject({ id: '1_75403', name: 'University Way NE & NE 42nd St' });
  });

  it('propagates not-found errors', async () => {
    const ctx = createToolContext(getStop);
    mockService.getStop.mockRejectedValue(
      new McpError(-32001, 'stop "bad_id" not found.', { id: 'bad_id' }),
    );
    const input = getStop.input.parse({ stopId: 'bad_id' });
    await expect(getStop.handler(input, ctx)).rejects.toThrow();
  });

  it('throws with data.reason "stop_not_found" from classifyError (#12)', async () => {
    const ctx = createToolContext(getStop);
    mockService.getStop.mockRejectedValue(
      new McpError(-32001, 'stop "1_INVALID" not found.', {
        id: '1_INVALID',
        reason: 'stop_not_found',
      }),
    );
    const input = getStop.input.parse({ stopId: '1_INVALID' });
    await expect(getStop.handler(input, ctx)).rejects.toMatchObject({
      data: { reason: 'stop_not_found' },
    });
  });

  it('formats stop with ID, code, and routes', () => {
    const blocks = getStop.format!(STOP_FIXTURE);
    const text = (blocks[0] as { text: string }).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('75403');
    expect(text).toContain('1_100259');
    expect(text).toContain('ACCESSIBLE');
  });

  it('formats sparse stop — missing direction and routes', () => {
    const sparse = {
      ...STOP_FIXTURE,
      direction: '',
      routeIds: [],
      wheelchairBoarding: 'UNKNOWN' as const,
    };
    const text = (getStop.format!(sparse)[0] as { text: string }).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('UNKNOWN');
  });
});

// ---- searchStops ----

describe('searchStops', () => {
  it('reports an ambiguous empty result and gives the stop-code lookup path', async () => {
    mockService.searchStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const result = await runToolContract(searchStops, { query: '75403' } as never);
    expect(result.structuredContent).toMatchObject({
      stops: [],
      notice: expect.stringContaining('Name search may be unavailable'),
    });
    expect(result.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: expect.stringContaining(
            'onebusaway_find_stops with coordinates and the stop code as query',
          ),
        }),
      ]),
    );
  });

  it('dispatches an over-cap count at 3500 with continuation guidance', async () => {
    mockService.searchStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: true });
    const result = await runToolContract(searchStops, { query: 'University', maxCount: 3501 });
    expect(mockService.searchStops).toHaveBeenCalledWith(
      { query: 'University', maxCount: 3500 },
      expect.anything(),
    );
    expect(result.structuredContent).toMatchObject({
      limitExceeded: true,
      truncated: true,
      cap: 3500,
      notice: expect.stringContaining('maxCount was reduced from 3501 to 3500.'),
    });
    const text = result.content.map((block) => ('text' in block ? block.text : '')).join('\n');
    expect(text).toContain('offset=1');
    expect(text).not.toMatch(/raise maxCount/i);
  });
  it('returns matching stops with limitExceeded flag', async () => {
    const ctx = createToolContext(searchStops);
    mockService.searchStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: false });
    const input = searchStops.input.parse({ query: '75403' });
    const result = await searchStops.handler(input, ctx);
    expect(result.stops).toHaveLength(1);
    expect(result.stops[0]!.id).toBe('1_75403');
    expect(result.limitExceeded).toBe(false);
  });

  it('enriches with query and count', async () => {
    const ctx = createToolContext(searchStops);
    mockService.searchStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: false });
    const input = searchStops.input.parse({ query: '75403' });
    await searchStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.query).toBe('75403');
    expect(enrichment.count).toBe(1);
    expect(enrichment.notice).toBeUndefined();
  });

  it('enriches with notice when no matches', async () => {
    const ctx = createToolContext(searchStops);
    mockService.searchStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = searchStops.input.parse({ query: 'nowhere' });
    await searchStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.count).toBe(0);
    expect(enrichment.notice).toMatch(/no stops|no match/i);
  });

  it('enriches with truncation notice when limitExceeded', async () => {
    const ctx = createToolContext(searchStops);
    mockService.searchStops.mockResolvedValue({ stops: [STOP_FIXTURE], limitExceeded: true });
    const input = searchStops.input.parse({ query: '75403', maxCount: 3 });
    await searchStops.handler(input, ctx);
    const enrichment = getEnrichment(ctx);
    expect(enrichment.notice).toMatch(/truncated/i);
    expect(enrichment).toMatchObject({ truncated: true, shown: 1, cap: 3 });
  });

  it('returns empty list when no matches', async () => {
    const ctx = createToolContext(searchStops);
    mockService.searchStops.mockResolvedValue({ stops: [], limitExceeded: false });
    const input = searchStops.input.parse({ query: 'nowhere' });
    const result = await searchStops.handler(input, ctx);
    expect(result.stops).toHaveLength(0);
  });

  it('formats empty results', () => {
    const text = (searchStops.format!({ stops: [], limitExceeded: false })[0] as { text: string })
      .text;
    expect(text).toMatch(/no stops/i);
  });

  it('formats stop results with ID', () => {
    const text = (
      searchStops.format!({ stops: [STOP_FIXTURE], limitExceeded: false })[0] as { text: string }
    ).text;
    expect(text).toContain('1_75403');
    expect(text).toContain('44 (ID: 1_100259, agency: 1)');
    expect(text).toContain('1_100262');
  });

  it('shows truncation notice in format when limitExceeded', () => {
    const text = (
      searchStops.format!({ stops: [STOP_FIXTURE], limitExceeded: true })[0] as { text: string }
    ).text;
    expect(text).toMatch(/truncated|maxCount/i);
  });

  it('renders coordinates at exact precision with full content parity', () => {
    const output = {
      stops: [{ ...STOP_FIXTURE, lat: 47.6586012, lon: -122.3146987 }],
      limitExceeded: false,
    };
    const content = searchStops.format!(output);
    const text = (content[0] as { text: string }).text;
    expect(text).toContain('47.6586012');
    expect(text).toContain('-122.3146987');
    expectContentParity(content, output);
  });
});
