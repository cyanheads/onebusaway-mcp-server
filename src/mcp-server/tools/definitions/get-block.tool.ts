/**
 * @fileoverview Fetch the full-day block schedule for a vehicle by block ID.
 * @module mcp-server/tools/definitions/get-block.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { fmtTimeSec, heading, listOrNone } from '@/mcp-server/tools/format-helpers.js';
import {
  checkTripSelectors,
  renderSelection,
  selectionCountFields,
  tripSelectionSchema,
  tripSelectorFields,
} from '@/mcp-server/tools/schedule-selection.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';
import type { BlockTrip } from '@/services/onebusaway/types.js';

const stopFields = {
  stopId: z.string().describe('Stop ID.'),
  stopName: z.string().nullable().describe('Referenced stop name, or null when unavailable.'),
};
const arrivalTime = z.number().describe('Arrival in GTFS seconds from midnight.');
const departureTime = z.number().describe('Departure in GTFS seconds from midnight.');
const trip = z.object({
  tripId: z.string().describe('Trip ID for follow-up onebusaway_get_trip calls.'),
  routeId: z
    .string()
    .nullable()
    .describe('Route ID from this trip’s reference, or null when unavailable.'),
  routeShortName: z
    .string()
    .nullable()
    .describe('Short name from the trip or its route, or null when unavailable.'),
  tripHeadsign: z
    .string()
    .nullable()
    .describe('Destination sign from this trip’s reference, or null when unavailable.'),
  distanceAlongBlock: z
    .number()
    .describe('Cumulative distance (meters) from block start to the first stop of this trip.'),
  accumulatedSlackTime: z
    .number()
    .describe('Cumulative slack in seconds at the start of this trip.'),
});
const blockConfiguration = z.object({
  activeServiceIds: z
    .array(z.string())
    .describe('Service IDs required active for this configuration.'),
  inactiveServiceIds: z
    .array(z.string())
    .describe('Service IDs required inactive for this configuration.'),
  trips: z
    .array(
      z
        .union([
          trip
            .extend({
              blockStopTimes: z
                .array(
                  z
                    .object({
                      ...stopFields,
                      arrivalTime,
                      departureTime,
                      pickupType: z
                        .number()
                        .optional()
                        .describe(
                          'GTFS pickup type (0=regular, 1=no pickup, 2=phone agency, 3=coordinate with driver).',
                        ),
                      dropOffType: z
                        .number()
                        .optional()
                        .describe(
                          'GTFS drop-off type (0=regular, 1=no dropoff, 2=phone agency, 3=coordinate with driver).',
                        ),
                    })
                    .describe('A stop time.'),
                )
                .describe('Ordered stop times.'),
            })
            .describe('Trip with complete stop times.'),
          trip
            .extend({
              stopCount: z.number().int().nonnegative().describe('Number of scheduled stops.'),
              firstStop: z
                .object({ ...stopFields, departureTime })
                .nullable()
                .describe('First stop or null for an empty sequence.'),
              lastStop: z
                .object({ ...stopFields, arrivalTime })
                .nullable()
                .describe('Last stop or null for an empty sequence.'),
            })
            .describe('Trip summary.'),
        ])
        .describe('A block trip.'),
    )
    .describe('Ordered trips in this configuration.'),
});

function summarizeTrip({ blockStopTimes, ...metadata }: BlockTrip) {
  const first = blockStopTimes[0];
  const last = blockStopTimes.at(-1);
  return {
    ...metadata,
    stopCount: blockStopTimes.length,
    firstStop: first
      ? { stopId: first.stopId, stopName: first.stopName, departureTime: first.departureTime }
      : null,
    lastStop: last
      ? { stopId: last.stopId, stopName: last.stopName, arrivalTime: last.arrivalTime }
      : null,
  };
}

/** Select complete trips in every block configuration before projecting endpoints. */
export const getBlock = tool('onebusaway_get_block', {
  title: 'Get Block Schedule',
  description:
    'Fetch block trip sequences with their stop times and service-calendar conditions. Top-level fields describe the first returned configuration; every remaining alternative is included without choosing a calendar date. Optionally select an exact tripId or complete trips having any departure in a half-open GTFS-seconds interval, independently in every configuration; selection counts trip occurrences before and after filtering. Without selectors, returns all trips with no default cap. Block IDs appear as blockId in onebusaway_get_trip responses; obtain a tripId from onebusaway_get_arrivals first.',
  annotations: { readOnlyHint: true },
  input: z
    .object({
      ...tripSelectorFields,
      includeStopTimes: z
        .boolean()
        .default(true)
        .describe(
          'Return full stop times by default. Set false for stop counts and endpoints only. Selectors always check complete trips.',
        ),
      blockId: oneBusAwayIdSchema.describe(
        'Block ID from a trip record. Obtain a tripId from onebusaway_get_arrivals, then call onebusaway_get_trip to get the blockId.',
      ),
    })
    .superRefine(checkTripSelectors),
  output: z.object({
    selection: tripSelectionSchema
      .extend({
        configurationCounts: z
          .array(
            z
              .object(selectionCountFields)
              .describe('Trip occurrence counts for one configuration.'),
          )
          .describe(
            'Preserved slot order: index 0 is the top-level first configuration; index 1 is alternateConfigurations[0], and so on, including empty slots.',
          ),
      })
      .optional()
      .describe(
        'Applied selectors and aggregate trip occurrence counts across every configuration; absent without selectors.',
      ),
    blockId: z.string().describe('Block ID.'),
    activeServiceIds: z
      .array(z.string())
      .describe('Service IDs required active for the first returned configuration.'),
    inactiveServiceIds: z
      .array(z.string())
      .describe('Service IDs required inactive for the first returned configuration.'),
    trips: blockConfiguration.shape.trips.describe(
      'All trips in the first returned configuration, in order.',
    ),
    alternateConfigurations: z
      .array(blockConfiguration.describe('An alternative block configuration.'))
      .describe('Remaining configurations in upstream order; empty when none exist.'),
  }),
  errors: [
    {
      reason: 'block_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Block ID does not exist on this instance.',
      recovery:
        'Obtain a blockId from onebusaway_get_trip. First call onebusaway_get_arrivals to get a tripId, then onebusaway_get_trip to retrieve the blockId.',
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
    notice: z
      .string()
      .optional()
      .describe('Alternative-configuration guidance or an aggregate empty-selection notice.'),
  },

  async handler(input, ctx) {
    const selectors = {
      ...(input.tripId?.trim() && { tripId: input.tripId }),
      ...(input.departureFromSec !== undefined && { departureFromSec: input.departureFromSec }),
      ...(input.departureBeforeSec !== undefined && {
        departureBeforeSec: input.departureBeforeSec,
      }),
    };
    const service = getOneBusAwayService();
    const block =
      Object.keys(selectors).length > 0
        ? await service.getBlock(input.blockId, ctx, selectors)
        : await service.getBlock(input.blockId, ctx);
    ctx.log.info('getBlock completed', {
      blockId: input.blockId,
      tripCount: block.trips.length,
    });
    const notices: string[] = [];
    if (block.alternateConfigurations.length > 0)
      notices.push(
        'Top-level fields describe the first returned configuration; alternative trip sequences are included with their calendar conditions.',
      );
    if (block.selection?.returned === 0)
      notices.push('No trips matched the applied selection in any configuration.');
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));
    if (input.includeStopTimes) return block;
    return {
      ...block,
      trips: block.trips.map(summarizeTrip),
      alternateConfigurations: block.alternateConfigurations.map((configuration) => ({
        ...configuration,
        trips: configuration.trips.map(summarizeTrip),
      })),
    };
  },

  format: (result) => {
    const lines: string[] = [
      heading('##', `Block ${result.blockId}`),
      '**First returned configuration** (service IDs are calendar conditions)',
      `**Trips:** ${result.trips.length}`,
      `**Active service IDs:** ${listOrNone(result.activeServiceIds)}`,
      `**Inactive service IDs:** ${listOrNone(result.inactiveServiceIds)}`,
    ];
    if (result.selection) {
      lines.push(renderSelection(result.selection));
      for (const [index, count] of result.selection.configurationCounts.entries())
        lines.push(
          `**Configuration ${index} (${index === 0 ? 'first returned' : `alternative ${index}`}):** total: ${count.total} | returned: ${count.returned}`,
        );
      if (result.selection.returned === 0)
        lines.push('No trips matched the applied selection in any configuration.');
    }

    const configurations = [result, ...result.alternateConfigurations];
    lines.push(`**Alternate configurations:** ${result.alternateConfigurations.length}`);
    if (result.alternateConfigurations.length > 0)
      lines.push(
        "Alternative trip sequences follow; no configuration is selected by today's date.",
      );
    for (const [index, configuration] of configurations.entries()) {
      if (index > 0)
        lines.push(
          `\n## Alternative configuration ${index}`,
          `**Active service IDs:** ${listOrNone(configuration.activeServiceIds)}`,
          `**Inactive service IDs:** ${listOrNone(configuration.inactiveServiceIds)}`,
          `**Trips:** ${configuration.trips.length}`,
        );
      for (const [i, t] of configuration.trips.entries()) {
        const hasStopTimes = 'blockStopTimes' in t;
        const first = hasStopTimes ? t.blockStopTimes[0] : t.firstStop;
        const last = hasStopTimes ? t.blockStopTimes.at(-1) : t.lastStop;
        const startTime = first ? fmtTimeSec(first.departureTime) : 'N/A';
        const endTime = last ? fmtTimeSec(last.arrivalTime) : 'N/A';
        lines.push('', heading('###', `Trip ${i + 1}: ${t.tripId}`));
        lines.push(
          `**Route:** ${inline(t.routeShortName ?? 'unknown')} | **Route ID:** ${inline(t.routeId ?? 'unknown')} | **Headsign:** ${inline(t.tripHeadsign ?? 'unknown')}`,
        );
        lines.push(`**Starts:** ${startTime} | **Ends:** ${endTime}`);
        lines.push(
          `**Stops:** ${hasStopTimes ? t.blockStopTimes.length : t.stopCount} | **Distance (distanceAlongBlock):** ${t.distanceAlongBlock}m from block start`,
        );
        lines.push(
          `**Cumulative slack at trip start (accumulatedSlackTime):** ${t.accumulatedSlackTime}s`,
        );
        if (!hasStopTimes) {
          if (first && last)
            lines.push(
              `- First: ${inline(first.stopId)} (${inline(first.stopName ?? 'unknown')}) [departureTime:${first.departureTime}]`,
              `- Last: ${inline(last.stopId)} (${inline(last.stopName ?? 'unknown')}) [arrivalTime:${last.arrivalTime}]`,
            );
          else lines.push('No endpoints.');
          continue;
        }
        for (const bst of t.blockStopTimes) {
          const pickup = bst.pickupType != null ? ` pickup:${bst.pickupType}` : '';
          const dropoff = bst.dropOffType != null ? ` dropoff:${bst.dropOffType}` : '';
          lines.push(
            `- stopId:${inline(bst.stopId)} (${inline(bst.stopName ?? 'unknown')}) arr ${fmtTimeSec(bst.arrivalTime)} [arrivalTime:${bst.arrivalTime}] dep ${fmtTimeSec(bst.departureTime)} [departureTime:${bst.departureTime}]${pickup}${dropoff}`,
          );
        }
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
