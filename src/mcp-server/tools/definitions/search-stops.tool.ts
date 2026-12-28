/**
 * @fileoverview Search for stops by name.
 * @module mcp-server/tools/definitions/search-stops.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { noticeTrailer } from '@/mcp-server/tools/format-helpers.js';
import {
  applyReadLimit,
  maxSearchPrefix,
  readCaps,
  readLimit,
  reportTruncation,
  searchTruncation,
  truncatedSearchAdvice,
} from '@/mcp-server/tools/read-limits.js';
import { renderStop, stopRoutesSchema } from '@/mcp-server/tools/stop-shared.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const searchStops = tool('onebusaway_search_stops', {
  title: 'Search Stops by Name',
  description:
    'Search for stops by name on instances that support name search. Returns matching stops with IDs and coordinates. For a stop code, use onebusaway_find_stops with nearby coordinates and the code as query.',
  annotations: { readOnlyHint: true },
  input: z.object({
    query: z.string().min(1).describe('Nonblank stop name fragment (e.g. "University Way").'),
    offset: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe(
        'Number of delivered matches to skip. Use nextOffset to continue. Each request fetches the whole prefix, which may shift when provider data changes.',
      ),
    maxCount: readLimit(
      z.number().positive(),
      readCaps.stops,
      10,
      `Maximum number of stops to return. Positive integer, default 10, applied cap ${readCaps.stops}.`,
      true,
    ),
  }),
  output: z.object({
    stops: z
      .array(
        z
          .object({
            id: z
              .string()
              .describe(
                'Agency-prefixed stop ID (e.g. "1_75403"). Use with onebusaway_get_arrivals.',
              ),
            code: z.string().describe('The stop code printed on the sign.'),
            name: z.string().describe('Stop name.'),
            lat: z.number().describe('Latitude of the stop.'),
            lon: z.number().describe('Longitude of the stop.'),
            direction: z.string().describe('Compass direction of travel at this stop.'),
            routeIds: z.array(z.string()).describe('IDs of routes that serve this stop.'),
            routes: stopRoutesSchema,
            wheelchairBoarding: z
              .enum(['ACCESSIBLE', 'NOT_ACCESSIBLE', 'UNKNOWN'])
              .describe('Wheelchair boarding status.'),
          })
          .describe('A transit stop with location and route information.'),
      )
      .describe('Stops matching the search query.'),
    nextOffset: z
      .number()
      .optional()
      .describe('Offset for the next page when this page advanced and more matches remain.'),
    limitExceeded: z
      .boolean()
      .describe(
        'True if OneBusAway reported additional matching stops beyond the returned results.',
      ),
  }),

  errors: [
    {
      reason: 'blank_query',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The query contains only whitespace.',
      recovery: 'Enter a stop name or fragment such as "University Way" in query.',
    },
    {
      reason: 'invalid_search_prefix',
      code: JsonRpcErrorCode.ValidationError,
      when: `The offset plus applied maxCount exceeds OneBusAway’s ${maxSearchPrefix} limit.`,
      recovery: 'Reduce offset or maxCount, or refine the query.',
    },
    {
      reason: 'rate_limited',
      code: JsonRpcErrorCode.RateLimited,
      retryable: true,
      when: 'No upstream request slot opened within the queue wait cap, or OneBusAway returned a rate limit response.',
      recovery:
        'Wait the seconds given in data.retryAfter, then retry — one API key is shared across all callers, so requests queue against a global budget rather than failing per caller.',
      thrownBy: 'service',
    },
  ],

  // Agent-facing context: query echo and empty-result guidance.
  enrichment: {
    query: z.string().describe('Search query sent to the API.'),
    count: z.number().describe('Number of stops returned.'),
    ...searchTruncation,
    notice: z
      .string()
      .optional()
      .describe('Applied input reductions and guidance when results are empty or truncated.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    if (!input.query.trim()) throw ctx.fail('blank_query');
    const notices: string[] = [];
    const maxCount = applyReadLimit('maxCount', input.maxCount, readCaps.stops, ctx, notices);
    if (input.offset + maxCount > maxSearchPrefix) throw ctx.fail('invalid_search_prefix');
    const result = await getOneBusAwayService().searchStops(
      { query: input.query, maxCount, ...(input.offset && { offset: input.offset }) },
      ctx,
    );
    const shown = result.stops.length;
    const nextOffset = result.limitExceeded && shown > 0 ? input.offset + shown : undefined;
    ctx.log.info('searchStops completed', {
      query: input.query,
      count: shown,
      limitExceeded: result.limitExceeded,
    });

    ctx.enrich({ query: input.query, count: shown });
    if (shown === 0 && !result.limitExceeded) {
      notices.push(
        input.offset > 0
          ? 'Search matches exhausted.'
          : `No stops returned for "${input.query}". Name search may be unavailable on this instance. Try a different name fragment or use onebusaway_find_stops with coordinates and the stop code as query.`,
      );
    }
    if (result.limitExceeded) {
      notices.push(truncatedSearchAdvice(input.offset, shown, maxCount, readCaps.stops));
      reportTruncation(ctx, shown, maxCount, notices);
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return {
      stops: result.stops,
      limitExceeded: result.limitExceeded,
      ...(nextOffset !== undefined && { nextOffset }),
    };
  },

  format: (result) => {
    const lines: string[] = [
      `**Stops found:** ${result.stops.length} | **Limit exceeded:** ${result.limitExceeded}`,
    ];
    if (result.limitExceeded) {
      lines.push('> Results truncated.');
    }
    if (result.nextOffset !== undefined) {
      lines.push(`**nextOffset:** ${result.nextOffset}`);
    }
    if (result.stops.length === 0) {
      lines.push('No stops returned.');
      return [{ type: 'text', text: lines.join('\n') }];
    }
    for (const s of result.stops) {
      lines.push('', ...renderStop(s));
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
