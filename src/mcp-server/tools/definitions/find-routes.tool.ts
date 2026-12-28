/**
 * @fileoverview Find transit routes near a geographic location.
 * @module mcp-server/tools/definitions/find-routes.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { heading, noticeTrailer, orNone, urlOrNone } from '@/mcp-server/tools/format-helpers.js';
import {
  applyReadLimit,
  locationOverflowAdvice,
  readCaps,
  readLimit,
  reportTruncation,
  searchTruncation,
} from '@/mcp-server/tools/read-limits.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const findRoutes = tool('onebusaway_find_routes', {
  title: 'Find Routes Near Location',
  description:
    'Find transit routes near a location, optionally filtered by name or number. Use routeId to fetch schedules or vehicles. For stop groupings call onebusaway_get_route with includeStops=true.',
  annotations: { readOnlyHint: true },
  input: z.object({
    lat: z.number().min(-90).max(90).describe('Latitude of the search center, in [-90, 90].'),
    lon: z.number().min(-180).max(180).describe('Longitude of the search center, in [-180, 180].'),
    radius: readLimit(
      z.number().positive(),
      readCaps.radius,
      500,
      `Half the side of the square search area in meters. Must be positive. Defaults to 500m, applied cap ${readCaps.radius}m. Ignored when latSpan and lonSpan are both set.`,
    ),
    maxCount: readLimit(
      z.number().positive(),
      readCaps.nearbyRoutes,
      10,
      `Maximum routes requested. Positive integer, default 10, applied cap ${readCaps.nearbyRoutes}.`,
      true,
    ),
    latSpan: z
      .number()
      .positive()
      .optional()
      .describe(
        'Optional bounding-box height in degrees, as an alternative to radius. Takes effect only when lonSpan is also set, in which case radius is ignored.',
      ),
    lonSpan: z
      .number()
      .positive()
      .optional()
      .describe(
        'Optional bounding-box width in degrees, as an alternative to radius. Takes effect only when latSpan is also set, in which case radius is ignored.',
      ),
    query: z
      .string()
      .optional()
      .describe(
        'Filter by route name or number (e.g. "44" or "Link Light Rail"). Blank means no filter.',
      ),
  }),
  output: z.object({
    routes: z
      .array(
        z
          .object({
            id: z
              .string()
              .describe(
                'Agency-prefixed route ID (e.g. "1_100259"). Use with onebusaway_get_schedule_for_route or onebusaway_get_vehicles.',
              ),
            shortName: z
              .string()
              .describe('The number or short name displayed on vehicles (e.g. "44").'),
            longName: z.string().describe('Full route name.'),
            description: z.string().describe('Route description.'),
            agencyId: z.string().describe('Agency ID that operates this route.'),
            agencyName: z.string().describe('Agency name that operates this route.'),
            type: z
              .number()
              .describe('GTFS route type: 0=tram, 1=subway, 2=rail, 3=bus, 4=ferry, 5=cable_car.'),
            color: z.string().nullable().describe('Route brand color hex (without #), or null.'),
            url: z.string().nullable().describe('Agency schedule page URL, or null.'),
          })
          .describe('A transit route with agency and type information.'),
      )
      .describe('Routes found near the specified location.'),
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

  // Agent-facing context: count, query echo, and empty-result guidance.
  enrichment: {
    ...searchTruncation,
    count: z.number().describe('Number of routes returned.'),
    query: z
      .string()
      .optional()
      .describe('Route name/number filter applied to the search, if any.'),
    notice: z
      .string()
      .optional()
      .describe('Applied input reductions and guidance when results are empty or truncated.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const notices: string[] = [];
    const maxCount = applyReadLimit(
      'maxCount',
      input.maxCount,
      readCaps.nearbyRoutes,
      ctx,
      notices,
    );
    const area =
      input.latSpan != null && input.lonSpan != null
        ? { latSpan: input.latSpan, lonSpan: input.lonSpan }
        : { radius: applyReadLimit('radius', input.radius, readCaps.radius, ctx, notices) };
    if (area.radius !== undefined && (input.latSpan !== undefined || input.lonSpan !== undefined)) {
      const [ignored, missing] =
        input.latSpan !== undefined ? ['latSpan', 'lonSpan'] : ['lonSpan', 'latSpan'];
      notices.push(
        `${ignored} was ignored because ${missing} is missing. Used radius=${area.radius} m.`,
      );
    }
    const query = input.query?.trim() ? input.query : undefined;
    const result = await getOneBusAwayService().findRoutes(
      {
        lat: input.lat,
        lon: input.lon,
        maxCount,
        ...area,
        ...(query && { query }),
      },
      ctx,
    );
    ctx.log.info('findRoutes completed', {
      count: result.routes.length,
      limitExceeded: result.limitExceeded,
    });

    ctx.enrich({ count: result.routes.length, ...(query && { query }) });
    if (result.outOfRange) {
      notices.push(
        'This location is outside the configured instance’s coverage. Check onebusaway_list_agencies for coverage areas.',
      );
    } else if (result.routes.length === 0 && !result.limitExceeded) {
      const advice =
        'latSpan' in area
          ? 'Try a different bounding box.'
          : area.radius < readCaps.radius
            ? 'Try a larger radius or a different location.'
            : 'Try a different location.';
      notices.push(
        query
          ? `No routes returned for "${query}". ${advice} You can also try a different query.`
          : `No routes found nearby. ${advice}`,
      );
    }
    if (result.limitExceeded) {
      notices.push(locationOverflowAdvice(maxCount, readCaps.nearbyRoutes));
      reportTruncation(ctx, result.routes.length, maxCount, notices);
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return result;
  },

  format: (result) => {
    const lines: string[] = [
      `**Routes found:** ${result.routes.length} | **Limit exceeded:** ${result.limitExceeded}`,
    ];
    if (result.outOfRange !== undefined) lines.push(`**Out of range:** ${result.outOfRange}`);
    if (result.limitExceeded) {
      lines.push('> Results truncated.');
    }
    if (result.routes.length === 0) {
      lines.push('No routes returned.');
      return [{ type: 'text', text: lines.join('\n') }];
    }
    for (const r of result.routes) {
      lines.push('', heading('##', `${r.shortName}${r.longName ? ` — ${r.longName}` : ''}`));
      lines.push(
        `**ID:** ${inline(r.id)} | **Agency:** ${inline(r.agencyName)} (${inline(r.agencyId)})`,
      );
      lines.push(`**Description:** ${orNone(r.description)}`);
      lines.push(`**Type:** ${r.type}`);
      lines.push(`**Color:** ${orNone(r.color, (c) => `#${c}`)}`);
      lines.push(`**Schedule URL:** ${urlOrNone(r.url)}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
