/**
 * @fileoverview Search for routes by name or number.
 * @module mcp-server/tools/definitions/search-routes.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { heading, noticeTrailer, orNone } from '@/mcp-server/tools/format-helpers.js';
import {
  applyReadLimit,
  maxSearchPrefix,
  readCaps,
  readLimit,
  reportTruncation,
  searchTruncation,
  truncatedSearchAdvice,
} from '@/mcp-server/tools/read-limits.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const searchRoutes = tool('onebusaway_search_routes', {
  title: 'Search Routes by Name or Number',
  description:
    'Search for routes by name or number on instances that support name search. Returns matching routes with IDs. For route discovery use onebusaway_find_routes near the service area or onebusaway_list_routes_for_agency with a known agency ID.',
  annotations: { readOnlyHint: true },
  input: z.object({
    query: z
      .string()
      .min(1)
      .describe('Nonblank route name or number (e.g. "44", "Link", or "RapidRide").'),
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
      readCaps.routes,
      10,
      `Maximum number of routes to return. Positive integer, default 10, applied cap ${readCaps.routes}.`,
      true,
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
                'Agency-prefixed route ID (e.g. "1_100259"). Use with onebusaway_get_vehicles or onebusaway_get_schedule_for_route.',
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
          })
          .describe('A transit route with agency and type information.'),
      )
      .describe('Routes matching the search query.'),
    nextOffset: z
      .number()
      .optional()
      .describe('Offset for the next page when this page advanced and more matches remain.'),
    limitExceeded: z
      .boolean()
      .describe(
        'True if OneBusAway reported additional matching routes beyond the returned results.',
      ),
  }),

  errors: [
    {
      reason: 'blank_query',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The query contains only whitespace.',
      recovery: 'Enter a route name or number such as "44" in query.',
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
    query: z.string().describe('Route name/number query sent to the API.'),
    count: z.number().describe('Number of routes returned.'),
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
    const maxCount = applyReadLimit('maxCount', input.maxCount, readCaps.routes, ctx, notices);
    if (input.offset + maxCount > maxSearchPrefix) throw ctx.fail('invalid_search_prefix');
    const result = await getOneBusAwayService().searchRoutes(
      { query: input.query, maxCount, ...(input.offset && { offset: input.offset }) },
      ctx,
    );
    const shown = result.routes.length;
    const nextOffset = result.limitExceeded && shown > 0 ? input.offset + shown : undefined;
    ctx.log.info('searchRoutes completed', {
      query: input.query,
      count: shown,
      limitExceeded: result.limitExceeded,
    });

    ctx.enrich({ query: input.query, count: shown });
    if (shown === 0 && !result.limitExceeded) {
      notices.push(
        input.offset > 0
          ? 'Search matches exhausted.'
          : `No routes returned for "${input.query}". Name search may be unavailable on this instance. Try onebusaway_find_routes with coordinates near the service area or onebusaway_list_routes_for_agency with a known agency ID.`,
      );
    }
    if (result.limitExceeded) {
      notices.push(truncatedSearchAdvice(input.offset, shown, maxCount, readCaps.routes));
      reportTruncation(ctx, shown, maxCount, notices);
    } else if (notices.length > 0) {
      ctx.enrich.notice(notices.join(' '));
    }

    return {
      routes: result.routes,
      limitExceeded: result.limitExceeded,
      ...(nextOffset !== undefined && { nextOffset }),
    };
  },

  format: (result) => {
    const lines: string[] = [
      `**Routes found:** ${result.routes.length} | **Limit exceeded:** ${result.limitExceeded}`,
    ];
    if (result.limitExceeded) {
      lines.push('> Results truncated.');
    }
    if (result.nextOffset !== undefined) {
      lines.push(`**nextOffset:** ${result.nextOffset}`);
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
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
