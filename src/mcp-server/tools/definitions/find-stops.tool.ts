/**
 * @fileoverview Find bus stops near a geographic location.
 * @module mcp-server/tools/definitions/find-stops.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { noticeTrailer } from '@/mcp-server/tools/format-helpers.js';
import {
  applyReadLimit,
  locationOverflowAdvice,
  readCaps,
  readLimit,
  reportTruncation,
  searchTruncation,
} from '@/mcp-server/tools/read-limits.js';
import { renderStop, stopRoutesSchema } from '@/mcp-server/tools/stop-shared.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const findStops = tool('onebusaway_find_stops', {
  title: 'Find Stops Near Location',
  description:
    'Find bus stops near a location. Returns stops with distance from the center, ID, name, direction, served routes, and wheelchair boarding status. Use stopId values from results to fetch real-time arrivals with onebusaway_get_arrivals. Optionally filter by stop code (the number printed on the stop sign, e.g. "75403").',
  annotations: { readOnlyHint: true },
  input: z.object({
    lat: z.number().min(-90).max(90).describe('Latitude of the search center, in [-90, 90].'),
    lon: z.number().min(-180).max(180).describe('Longitude of the search center, in [-180, 180].'),
    radius: readLimit(
      z.number().positive(),
      readCaps.radius,
      300,
      `Half the side of the square search area in meters. Must be positive. Defaults to 300m, applied cap ${readCaps.radius}m.`,
    ),
    maxCount: readLimit(
      z.number().positive(),
      readCaps.nearbyStops,
      100,
      `Maximum stops requested. Positive integer, default 100, applied cap ${readCaps.nearbyStops}.`,
      true,
    ),
    query: z
      .string()
      .optional()
      .describe(
        'Optional stop code filter (the number printed on the stop sign, e.g. "75403"). Blank means no filter. If no candidate lies inside the square, OneBusAway can return its closest match outside it.',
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
            distanceMeters: z
              .number()
              .describe(
                'Great-circle distance from the search center, rounded to the nearest meter.',
              ),
            lat: z.number().describe('Latitude of the stop.'),
            lon: z.number().describe('Longitude of the stop.'),
            direction: z.string().describe('Compass direction of travel at this stop (e.g. "NW").'),
            routeIds: z.array(z.string()).describe('IDs of routes that serve this stop.'),
            routes: stopRoutesSchema,
            wheelchairBoarding: z
              .enum(['ACCESSIBLE', 'NOT_ACCESSIBLE', 'UNKNOWN'])
              .describe('Wheelchair boarding status.'),
          })
          .describe('A transit stop with location and route information.'),
      )
      .describe('Stops returned by OneBusAway in provider order.'),
    outOfRange: z
      .boolean()
      .optional()
      .describe(
        'Whether OneBusAway marked this location outside instance coverage. Omitted when unreported.',
      ),
    limitExceeded: z
      .boolean()
      .describe(
        'True when OneBusAway truncated the result. Repeating the search can return different rows.',
      ),
  }),
  errors: [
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

  // Agent-facing context: stop count, query echo, and guidance for empty or truncated results.
  enrichment: {
    ...searchTruncation,
    count: z.number().describe('Number of stops returned.'),
    query: z.string().optional().describe('Stop code filter applied to the search, if any.'),
    notice: z
      .string()
      .optional()
      .describe('Applied input reductions and guidance when results are empty or truncated.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const notices: string[] = [];
    const maxCount = applyReadLimit('maxCount', input.maxCount, readCaps.nearbyStops, ctx, notices);
    const radius = applyReadLimit('radius', input.radius, readCaps.radius, ctx, notices);
    const query = input.query?.trim() ? input.query : undefined;
    const result = await getOneBusAwayService().findStops(
      {
        lat: input.lat,
        lon: input.lon,
        maxCount,
        radius,
        ...(query && { query }),
      },
      ctx,
    );
    // Match OneBusAway's SphericalGeometryLibrary.bounds before rounding distances.
    const earthRadiusMeters = 6_371_010;
    const radians = Math.PI / 180;
    const cosLat = Math.cos(input.lat * radians);
    const stops = result.stops.map((stop) => {
      const dLat = (stop.lat - input.lat) * radians;
      const dLon = (stop.lon - input.lon) * radians;
      const haversine =
        Math.sin(dLat / 2) ** 2 + cosLat * Math.cos(stop.lat * radians) * Math.sin(dLon / 2) ** 2;
      const distanceMeters = Math.round(
        2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(haversine))),
      );
      return { ...stop, distanceMeters };
    });
    const [candidate] = stops;
    if (
      query &&
      candidate &&
      stops.length === 1 &&
      (Math.abs(candidate.lat - input.lat) * radians * earthRadiusMeters > radius ||
        Math.abs(candidate.lon - input.lon) * radians * earthRadiusMeters * cosLat > radius)
    ) {
      notices.push(
        `The closest code match, ${candidate.id}, is outside the search square, ${candidate.distanceMeters} m from the center.`,
      );
    }
    ctx.log.info('findStops completed', {
      count: result.stops.length,
      limitExceeded: result.limitExceeded,
    });

    ctx.enrich({ count: result.stops.length, ...(query && { query }) });
    if (result.outOfRange) {
      notices.push(
        'This location is outside the configured instance’s coverage. Check onebusaway_list_agencies for coverage areas.',
      );
    } else if (result.stops.length === 0 && !result.limitExceeded) {
      const advice =
        radius < readCaps.radius
          ? ' Try a larger radius or a different location.'
          : ' Try a different location.';
      notices.push(
        query
          ? `No stops found with code "${query}" within ${radius}m on each axis. Verify the code.${advice}`
          : `No stops found within ${radius}m on each axis.${advice}`,
      );
    }
    if (result.limitExceeded) {
      notices.push(locationOverflowAdvice(maxCount, readCaps.nearbyStops));
      reportTruncation(ctx, result.stops.length, maxCount, notices);
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return { ...result, stops };
  },

  format: (result) => {
    const lines: string[] = [
      `**Stops found:** ${result.stops.length} | **Limit exceeded:** ${result.limitExceeded}`,
    ];
    if (result.outOfRange !== undefined) lines.push(`**Out of range:** ${result.outOfRange}`);
    if (result.limitExceeded) {
      lines.push('> Results truncated.');
    }
    for (const s of result.stops) {
      lines.push('', ...renderStop(s), `**Distance:** ${s.distanceMeters} m`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
