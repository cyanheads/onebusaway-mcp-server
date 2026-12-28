/**
 * @fileoverview Filter and page the routes operated by a specific agency.
 * @module mcp-server/tools/definitions/list-routes-for-agency.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { foldRouteName } from '@/mcp-server/tools/fold-route-name.js';
import { heading, noticeTrailer, orNone, urlOrNone } from '@/mcp-server/tools/format-helpers.js';
import { pageById } from '@/mcp-server/tools/page-by-id.js';
import { applyReadLimit, readCaps, readLimit } from '@/mcp-server/tools/read-limits.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const listRoutesForAgency = tool('onebusaway_list_routes_for_agency', {
  title: 'List Routes for Agency',
  description:
    'Browse an agency’s routes in route ID order. Filter by route number, name or description when name search misses a route. Use nextOffset to continue. Get agencyId values from onebusaway_list_agencies.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.object({
    query: z
      .string()
      .optional()
      .describe(
        'Case-insensitive substring of short name, long name or description. Also matches variants in spacing, accents, dashes and quotes, including spaces around dashes and slashes. Omit or send an empty string for all routes. Whitespace alone is invalid.',
      ),
    offset: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe('Number of matching routes to skip. Use nextOffset to continue.'),
    limit: readLimit(
      z.number().positive(),
      readCaps.agencyRoutes,
      500,
      `Maximum routes per page. Positive integer, default 500, applied cap ${readCaps.agencyRoutes}.`,
      true,
    ),
    agencyId: oneBusAwayIdSchema.describe(
      'Agency ID (e.g. "1" for Metro Transit, "40" for Sound Transit). Use onebusaway_list_agencies to discover IDs.',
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
                'Agency-prefixed route ID. Use with onebusaway_get_schedule_for_route or onebusaway_get_vehicles.',
              ),
            shortName: z.string().describe('The number or short name displayed on vehicles.'),
            longName: z.string().describe('Full route name.'),
            description: z.string().describe('Route description.'),
            type: z
              .number()
              .describe('GTFS route type: 0=tram, 1=subway, 2=rail, 3=bus, 4=ferry, 5=cable_car.'),
            color: z.string().nullable().describe('Route brand color hex (without #), or null.'),
            url: z.string().nullable().describe('Agency schedule page URL, or null.'),
          })
          .describe('A transit route operated by this agency.'),
      )
      .describe('Matching routes on this page.'),
    total: z
      .number()
      .describe('Number of matching routes received from OneBusAway before local pagination.'),
    nextOffset: z
      .number()
      .optional()
      .describe('Offset of the next page when more matching routes are available locally.'),
    limitExceeded: z
      .boolean()
      .describe(
        'True if the upstream capped the route list — some routes were omitted. Local paging cannot retrieve the missing rows.',
      ),
  }),
  errors: [
    {
      reason: 'blank_query',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The query contains only whitespace.',
      recovery: 'Omit query for the full list or supply a route number or name.',
    },
    {
      reason: 'agency_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Agency ID does not exist on this instance.',
      recovery: 'Use onebusaway_list_agencies to get valid agency IDs for this instance.',
      thrownBy: 'service',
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

  // Agent-facing context: agency echo, route count, and empty-result guidance.
  enrichment: {
    agencyId: z.string().describe('Agency ID queried.'),
    count: z.number().describe('Number of routes on this page.'),
    notice: z
      .string()
      .optional()
      .describe('Applied limit, page guidance, empty results and upstream truncation.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    if (input.query && !input.query.trim()) throw ctx.fail('blank_query');
    const query = input.query?.toLowerCase();
    const folded = query && foldRouteName(query);
    const notices: string[] = [];
    const limit = applyReadLimit('limit', input.limit, readCaps.agencyRoutes, ctx, notices);
    const result = await getOneBusAwayService().listRoutesForAgency(input.agencyId, ctx);
    const matches = query
      ? result.routes.filter((route) =>
          [route.shortName, route.longName, route.description].some(
            (value) =>
              value.toLowerCase().includes(query) ||
              (folded && foldRouteName(value).includes(folded)),
          ),
        )
      : result.routes;
    const { rows, total, nextOffset } = pageById(matches, (route) => route.id, input.offset, limit);
    ctx.log.info('listRoutesForAgency completed', {
      agencyId: input.agencyId,
      count: rows.length,
      total,
      limitExceeded: result.limitExceeded,
    });
    ctx.enrich({ agencyId: input.agencyId, count: rows.length });
    if (query && !total) {
      notices.push(
        `No matches. OneBusAway returned ${result.routes.length} ${result.routes.length === 1 ? 'route' : 'routes'} before filtering. Try another query or omit it.`,
      );
    } else if (input.offset && !rows.length) {
      notices.push('The returned route list is exhausted.');
    } else if (!total && !result.limitExceeded) {
      notices.push(
        `No routes found for agency ${input.agencyId}. Verify the agency ID with onebusaway_list_agencies.`,
      );
    } else if (nextOffset !== undefined) {
      notices.push(`Continue with offset=${nextOffset} and the same filters.`);
    }
    if (result.limitExceeded)
      notices.push('Results truncated upstream. Local paging cannot retrieve omitted routes.');
    if (notices.length) ctx.enrich.notice(notices.join(' '));
    return {
      routes: rows,
      total,
      ...(nextOffset !== undefined && { nextOffset }),
      limitExceeded: result.limitExceeded,
    };
  },

  format: (result) => {
    const lines: string[] = [
      `**Routes:** ${result.routes.length} | **Limit exceeded:** ${result.limitExceeded}`,
    ];
    lines.push(`**Total matches:** ${result.total}`);
    if (result.nextOffset !== undefined) lines.push(`**nextOffset:** ${result.nextOffset}`);
    if (result.limitExceeded) {
      lines.push('> Results truncated upstream — some routes omitted.');
    }
    if (result.routes.length === 0) {
      lines.push('No routes on this page.');
      return [{ type: 'text', text: lines.join('\n') }];
    }
    for (const r of result.routes) {
      lines.push('', heading('##', `${r.shortName}${r.longName ? ` — ${r.longName}` : ''}`));
      lines.push(`**ID:** ${inline(r.id)} | **Type:** ${r.type}`);
      lines.push(`**Description:** ${orNone(r.description)}`);
      lines.push(`**Color:** ${orNone(r.color, (c) => `#${c}`)}`);
      lines.push(`**Schedule URL:** ${urlOrNone(r.url)}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
