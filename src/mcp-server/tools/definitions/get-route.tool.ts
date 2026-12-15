/**
 * @fileoverview Fetch details for a specific route by ID.
 * @module mcp-server/tools/definitions/get-route.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { heading, orNone, urlOrNone } from '@/mcp-server/tools/format-helpers.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const getRoute = tool('onebusaway_get_route', {
  title: 'Get Route Details',
  description:
    'Fetch details for a specific route by ID. Returns short name, description, agency, route type, and schedule URL. Route IDs use agency-prefixed format: {agencyId}_{localId} (e.g. "1_100259").',
  annotations: { readOnlyHint: true },
  input: z.object({
    routeId: oneBusAwayIdSchema.describe(
      'Raw agency-prefixed route ID (e.g. "1_100259"). Use onebusaway_find_routes or onebusaway_list_routes_for_agency to discover IDs.',
    ),
  }),
  output: z.object({
    id: z.string().describe('Agency-prefixed route ID.'),
    shortName: z.string().describe('The number or short name displayed on vehicles (e.g. "44").'),
    longName: z.string().describe('Full route name.'),
    description: z.string().describe('Route description.'),
    agencyId: z.string().describe('Agency ID that operates this route.'),
    agencyName: z.string().describe('Agency name that operates this route.'),
    type: z
      .number()
      .describe('GTFS route type: 0=tram, 1=subway, 2=rail, 3=bus, 4=ferry, 5=cable_car.'),
    color: z.string().nullable().describe('Route brand color hex (without #), or null.'),
    url: z.string().nullable().describe('Agency schedule page URL, or null.'),
  }),
  errors: [
    {
      reason: 'route_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Route ID does not exist on this instance.',
      recovery:
        'Look up the route with onebusaway_find_routes or onebusaway_list_routes_for_agency to get a valid ID.',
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

  async handler(input, ctx) {
    const route = await getOneBusAwayService().getRoute(input.routeId, ctx);
    ctx.log.info('getRoute completed', { routeId: input.routeId });
    return route;
  },

  format: (result) => {
    const lines: string[] = [
      heading('##', `${result.shortName}${result.longName ? ` — ${result.longName}` : ''}`),
      `**ID:** ${inline(result.id)}`,
      `**Agency:** ${inline(result.agencyName)} (${inline(result.agencyId)})`,
    ];
    lines.push(`**Description:** ${orNone(result.description)}`);
    lines.push(`**Type:** ${result.type}`);
    lines.push(`**Color:** ${orNone(result.color, (c) => `#${c}`)}`);
    lines.push(`**Schedule URL:** ${urlOrNone(result.url)}`);
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
