/**
 * @fileoverview Page an agency’s positioned vehicles in ID order.
 * @module mcp-server/tools/definitions/get-vehicles.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { coords, heading, noticeTrailer, orNone } from '@/mcp-server/tools/format-helpers.js';
import { pageById } from '@/mcp-server/tools/page-by-id.js';
import { applyReadLimit, readCaps, readLimit } from '@/mcp-server/tools/read-limits.js';
import {
  deviation,
  reportTime,
  snapshotTime,
  telemetryFields,
  tripServiceDate,
  vehicleCoordinates,
} from '@/mcp-server/tools/telemetry.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const getVehicles = tool('onebusaway_get_vehicles', {
  title: 'Get Vehicle Positions',
  description:
    'Browse agency vehicles with coordinates in vehicle ID order. Combine routeId, vehicleId and onTripOnly before paging. Positions may be estimated or stale. Check status and the last location report. Compare report dates with currentTime and use nextOffset to continue. Records missing coordinates are counted separately. Use agencyId values from onebusaway_list_agencies.',
  annotations: { readOnlyHint: true },
  input: z.object({
    limit: readLimit(
      z.number().positive(),
      readCaps.vehicles,
      100,
      `Maximum vehicles per page. Positive integer, default 100, applied cap ${readCaps.vehicles}.`,
      true,
    ),
    offset: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe(
        'Skip this many matching vehicles. Use nextOffset to continue. Each page reads a fresh snapshot, so vehicles may repeat or be missed.',
      ),
    agencyId: oneBusAwayIdSchema.describe(
      'Raw agency ID for the vehicle records to query. Use the agency namespace from a known vehicle ID, or browse IDs with onebusaway_list_agencies. The vehicle agency can differ from the route agency.',
    ),
    routeId: z
      .string()
      .optional()
      .describe('Exact agency-prefixed route ID to match locally. Blank means all routes.'),
    vehicleId: z
      .string()
      .optional()
      .describe('Exact vehicle ID to match locally (e.g. "1_8253"). Blank means all vehicles.'),
    onTripOnly: z
      .boolean()
      .default(false)
      .describe(
        'Require a trip ID, even if its reference is missing. A trip ID alone does not establish passenger service. Defaults to false.',
      ),
  }),
  output: z.object({
    currentTime: snapshotTime,
    timezone: z
      .string()
      .describe('Validated timezone of the requested agency, or UTC when unavailable or invalid.'),
    omittedWithoutPosition: z
      .number()
      .describe(
        'Agency-wide records omitted because latitude or longitude is missing, counted before route filtering.',
      ),
    omittedWithoutPositionOnRoute: z
      .number()
      .optional()
      .describe(
        'Omitted records whose canonical current trip resolves to the requested route; present only with a route filter.',
      ),
    total: z
      .number()
      .describe('Matching vehicles with coordinates in this upstream response before paging.'),
    nextOffset: z
      .number()
      .optional()
      .describe('Offset for the next page if more matching vehicles remain in this snapshot.'),
    vehicles: z
      .array(
        z
          .object({
            vehicleId: z.string().describe('Vehicle ID.'),
            tripId: z
              .string()
              .nullable()
              .describe(
                'Active trip ID, falling back to the vehicle trip ID when absent; null if neither is available. All trip metadata resolves only from this ID.',
              ),
            routeId: z.string().nullable().describe('Current route ID, or null.'),
            routeShortName: z.string().nullable().describe('Route short name, or null.'),
            tripHeadsign: z.string().nullable().describe('Destination sign text, or null.'),
            ...telemetryFields,
            status: z.string().nullable().describe('Raw vehicle status, or null when missing.'),
            serviceDateMs: tripServiceDate.describe(
              'Service-day midnight for the active trip in Unix milliseconds. Null for a fallback trip ID or a missing date. Pass with tripId to onebusaway_get_trip when available.',
            ),
            position: vehicleCoordinates.describe('Vehicle position, possibly estimated.'),
            lastUpdateTime: z
              .number()
              .describe('Last vehicle update of any kind in Unix milliseconds.'),
            phase: z
              .string()
              .describe('Current journey phase (e.g. "in_progress", "layover_before").'),
            orientation: z
              .number()
              .nullable()
              .describe(
                'Counter-clockwise degrees from east (0=east, 90=north, 180=west, 270=south), not a compass bearing; null if unavailable.',
              ),
            nextStop: z.string().nullable().describe('Stop ID of the next stop, or null.'),
          })
          .describe('A vehicle position entry.'),
      )
      .describe('Matching vehicles on this page.'),
    limitExceeded: z
      .boolean()
      .describe(
        'True if the upstream capped the vehicle list — some vehicles were omitted. Local paging with nextOffset cannot recover those vehicles.',
      ),
  }),
  errors: [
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

  // Agent-facing context: applied filters, count and empty-result guidance.
  enrichment: {
    agencyId: z.string().describe('Agency ID queried.'),
    routeId: z.string().optional().describe('Route ID filter applied client-side, if any.'),
    vehicleId: z.string().optional().describe('Exact vehicle ID filter, if applied.'),
    onTripOnly: z
      .boolean()
      .optional()
      .describe('True when only records with trip IDs were selected.'),
    count: z.number().describe('Number of vehicles on this page.'),
    notice: z
      .string()
      .optional()
      .describe('Applied limits, page guidance, omissions and upstream truncation.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const notices: string[] = [];
    const limit = applyReadLimit('limit', input.limit, readCaps.vehicles, ctx, notices);
    const filters = {
      agencyId: input.agencyId,
      ...(input.routeId?.trim() && { routeId: input.routeId }),
      ...(input.vehicleId?.trim() && { vehicleId: input.vehicleId }),
      ...(input.onTripOnly && { onTripOnly: true }),
    };
    const { unconfirmedAgency, routeMissing, vehicleMatch, ...result } =
      await getOneBusAwayService().getVehicles(filters, ctx);
    const { rows, total, nextOffset } = pageById(
      result.vehicles,
      (v) => v.vehicleId,
      input.offset,
      limit,
    );
    ctx.log.info('getVehicles completed', {
      total,
      agencyId: input.agencyId,
      count: rows.length,
      limitExceeded: result.limitExceeded,
    });

    ctx.enrich({ ...filters, count: rows.length });
    const tripless = result.vehicles.reduce(
      (count, v) => (v.tripId === null ? count + 1 : count),
      0,
    );
    if (tripless) {
      notices.push(`Matches without a trip ID: ${tripless} of ${total} before paging.`);
      if (rows.some((v) => v.tripId === null)) {
        notices.push('Set onTripOnly=true to show only vehicles with trip IDs.');
      }
    }
    if (result.omittedWithoutPosition > 0) {
      notices.push(
        `${result.omittedWithoutPosition} agency records omitted without position coordinates.`,
      );
    }
    if (result.limitExceeded) {
      notices.push(
        'Results truncated upstream. Local paging with nextOffset cannot recover omitted vehicles.',
      );
    }
    if (total > 0 && rows.length === 0) {
      notices.push('The returned vehicle list is exhausted.');
    } else if (total === 0) {
      notices.push(
        `No vehicles with coordinates matched within vehicle agency ${filters.agencyId}.`,
      );
      if (unconfirmedAgency) {
        notices.push(
          'OneBusAway returned an empty list without a reference for this agency. An unknown ID can look the same. Check onebusaway_list_agencies.',
        );
      }
      if (routeMissing) {
        notices.push(
          `No record in this response resolved to route ${filters.routeId}. Check the prefixed ID in onebusaway_list_routes_for_agency. Vehicle and route agencies can differ.`,
        );
      } else if (filters.routeId && !filters.vehicleId && result.omittedWithoutPositionOnRoute) {
        notices.push(`Only records without coordinates matched route ${filters.routeId}.`);
      }
      if (vehicleMatch === 'absent') {
        notices.push(
          `Vehicle ${filters.vehicleId} was absent from this response. Check its agency prefix.`,
        );
      } else if (vehicleMatch === 'excluded') {
        notices.push(
          `Vehicle ${filters.vehicleId} was returned but excluded by the other filters.`,
        );
      } else if (vehicleMatch === 'unpositioned') {
        notices.push(`Vehicle ${filters.vehicleId} matched but was returned without coordinates.`);
      }
    }
    if (nextOffset !== undefined || (input.offset > 0 && rows.length > 0)) {
      if (nextOffset !== undefined)
        notices.push(
          `Showing ${rows.length} of ${total} matches. Continue with offset=${nextOffset} and the same filters.`,
        );
      notices.push('Each page reads a fresh snapshot, so vehicles may repeat or be missed.');
    }
    if (notices.length) ctx.enrich.notice(notices.join(' '));

    return { ...result, vehicles: rows, total, ...(nextOffset !== undefined && { nextOffset }) };
  },

  format: (result) => {
    const lines: string[] = [
      `**Timezone:** ${inline(result.timezone)}`,
      `**Current time:** ${reportTime(result.currentTime, result.timezone, 'datetime')}`,
      `**Vehicles:** ${result.vehicles.length} | **Limit exceeded:** ${result.limitExceeded}`,
      `**Omitted without position (agency):** ${result.omittedWithoutPosition}`,
    ];
    lines.push(`**Total matches:** ${result.total}`);
    if (result.nextOffset !== undefined) lines.push(`**nextOffset:** ${result.nextOffset}`);
    if (result.omittedWithoutPositionOnRoute !== undefined) {
      lines.push(`**Omitted without position (route):** ${result.omittedWithoutPositionOnRoute}`);
    }
    if (result.omittedWithoutPosition > 0) {
      lines.push('> Records without latitude or longitude are omitted from positions.');
    }
    if (result.limitExceeded) {
      lines.push('> Results truncated upstream — nextOffset cannot recover omitted vehicles.');
    }
    if (result.vehicles.length === 0) {
      lines.push(
        result.total ? 'No vehicles on this page.' : 'No vehicles with coordinates returned.',
      );
      return [{ type: 'text', text: lines.join('\n') }];
    }
    for (const v of result.vehicles) {
      lines.push('', heading('##', `Vehicle ${v.vehicleId}`));
      lines.push(
        `**Route:** ${orNone(v.routeShortName)}${v.tripHeadsign ? ` → ${inline(v.tripHeadsign)}` : ''}`,
      );
      lines.push(`**Route ID:** ${orNone(v.routeId)}`);
      lines.push(`**Trip ID:** ${orNone(v.tripId)}`);
      lines.push(`**Position:** ${coords(v.position.lat, v.position.lon)}`);
      lines.push(`**Phase:** ${inline(v.phase)} | **Predicted:** ${v.predicted}`);
      lines.push(`**Status:** ${orNone(v.status)}`);
      lines.push(`**Service date (Unix ms):** ${orNone(v.serviceDateMs)}`);
      lines.push(
        `**Last location update:** ${reportTime(v.lastLocationUpdateTime, result.timezone, 'datetime')}`,
      );
      lines.push(`**Schedule deviation:** ${deviation(v.scheduleDeviation)}`);
      lines.push(
        `**Orientation (0=east, counter-clockwise):** ${orNone(v.orientation, (o) => `${o}°`)}`,
      );
      lines.push(`**Next stop:** ${orNone(v.nextStop)}`);
      lines.push(`**Last update:** ${reportTime(v.lastUpdateTime, result.timezone, 'datetime')}`);
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
