/**
 * @fileoverview Fetch details for a specific route by ID.
 * @module mcp-server/tools/definitions/get-route.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import {
  heading,
  listOrNone,
  noticeTrailer,
  orNone,
  urlOrNone,
} from '@/mcp-server/tools/format-helpers.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const routeStop = z
  .object({
    id: z.string().describe('Stop ID for onebusaway_get_stop or onebusaway_get_arrivals.'),
    code: z.string().nullable().describe('Posted stop code, if available.'),
    name: z.string().nullable().describe('Stop name, if available.'),
    lat: z.number().nullable().describe('Latitude in degrees, if available.'),
    lon: z.number().nullable().describe('Longitude in degrees, if available.'),
    direction: z.string().nullable().describe('Compass direction at the stop, if available.'),
    wheelchairBoarding: z
      .string()
      .nullable()
      .describe('Provider wheelchair boarding status, if available.'),
  })
  .describe('Stop reference. Missing references retain the ID with null details.');

function renderRouteStop(stop: z.infer<typeof routeStop>) {
  return `- ${inline(stop.id)} | ${orNone(stop.name)} | Code: ${orNone(stop.code)} | Lat: ${orNone(stop.lat)} | Lon: ${orNone(stop.lon)} | Direction: ${orNone(stop.direction)} | Wheelchair: ${orNone(stop.wheelchairBoarding)}`;
}

export const getRoute = tool('onebusaway_get_route', {
  title: 'Get Route Details',
  description:
    'Fetch a route’s names, description, agency, type and schedule URL. Set includeStops to read stop groups by destination where available. Groups describe a route. Use onebusaway_get_trip for the itinerary of a specific trip.',
  annotations: { readOnlyHint: true },
  input: z.object({
    includeStops: z
      .boolean()
      .default(false)
      .describe(
        'Fetch stop groups and ungrouped stops in a second request. Defaults to false. If the second request fails, the call fails.',
      ),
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
    stopGroupings: z
      .array(
        z
          .object({
            type: z
              .string()
              .nullable()
              .describe('Provider grouping type, such as direction, or null if absent.'),
            ordered: z
              .boolean()
              .nullable()
              .describe(
                'Whether the provider marks this grouping as ordered. Null means unspecified.',
              ),
            stopGroups: z
              .array(
                z
                  .object({
                    id: z.string().nullable().describe('Group ID as published, or null if absent.'),
                    directionId: z
                      .string()
                      .nullable()
                      .describe('Group ID for direction groups only, otherwise null.'),
                    names: z
                      .array(z.string())
                      .describe('Destination names supplied for this group.'),
                    stops: z
                      .array(routeStop)
                      .describe(
                        'Stops in source order, including repeats. Infer travel order only for ordered groups.',
                      ),
                  })
                  .describe('One group of stops.'),
              )
              .describe('Groups in provider order.'),
          })
          .describe('One provider grouping.'),
      )
      .optional()
      .describe('Stop groupings when includeStops is true.'),
    ungroupedStops: z
      .array(routeStop)
      .optional()
      .describe('Stops outside every group when includeStops is true. No travel order is implied.'),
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

  enrichment: {
    notice: z.string().optional().describe('Count of stop IDs without reference records.'),
  },
  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const service = getOneBusAwayService();
    const route = await service.getRoute(input.routeId, ctx);
    ctx.log.info('getRoute completed', { routeId: input.routeId });
    if (!input.includeStops) return route;
    const { missingCount, ...stops } = await service.getRouteStops(input.routeId, ctx);
    if (missingCount)
      ctx.enrich.notice(
        `${missingCount} distinct stop ID${missingCount === 1 ? '' : 's'} without reference details. Try onebusaway_get_stop for individual stops.`,
      );
    return { ...route, ...stops };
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
    if (result.stopGroupings) {
      lines.push('', `**Stop groupings:** ${result.stopGroupings.length}`);
      for (const grouping of result.stopGroupings) {
        lines.push(
          `**Type:** ${orNone(grouping.type)} | **Ordered:** ${grouping.ordered ?? 'unknown'}`,
        );
        for (const group of grouping.stopGroups) {
          lines.push(
            `**Group:** ${orNone(group.id)} | **Direction ID:** ${orNone(group.directionId)} | **Destinations:** ${listOrNone(group.names)}`,
          );
          lines.push(...group.stops.map(renderRouteStop));
        }
      }
    }
    if (result.ungroupedStops) {
      lines.push('', `**Ungrouped stops:** ${result.ungroupedStops.length}`);
      lines.push(...result.ungroupedStops.map(renderRouteStop));
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
