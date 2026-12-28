/**
 * @fileoverview Route timetable with trip summaries or complete stop sequences.
 * @module mcp-server/tools/definitions/get-schedule-for-route.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import {
  fmtTimeSec,
  formatEpoch,
  heading,
  noticeTrailer,
  orNone,
} from '@/mcp-server/tools/format-helpers.js';
import {
  checkTripSelectors,
  renderSelection,
  tripSelectionSchema,
  tripSelectorFields,
} from '@/mcp-server/tools/schedule-selection.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const tripFields = {
  tripId: z
    .string()
    .describe(
      'Exact trip ID for onebusaway_get_trip or for retrieving this sequence with includeStopTimes.',
    ),
  tripHeadsign: z.string().describe('Destination sign text.'),
  directionId: z
    .string()
    .nullable()
    .describe(
      'Direction used to group trips, from the schedule grouping or trip reference. Null when unknown.',
    ),
  serviceId: z.string().describe('Service calendar ID.'),
};
const stopFields = {
  stopId: z.string().describe('Stop ID.'),
  stopName: z.string().describe('Stop name.'),
};
const arrivalTime = z
  .number()
  .nullable()
  .describe(
    'Scheduled arrival in GTFS seconds from midnight, possibly beyond 24:00. Null if unavailable.',
  );
const departureTime = z
  .number()
  .nullable()
  .describe(
    'Scheduled departure in GTFS seconds from midnight, possibly beyond 24:00. Null if unavailable.',
  );

function clock(seconds: number | null, exact = true): string {
  if (seconds === null) return 'unknown';
  return exact ? `${fmtTimeSec(seconds)} [${seconds}s]` : fmtTimeSec(seconds);
}

const directionId = z
  .string()
  .optional()
  .describe(
    'Exact direction ID from a trip in this timetable. Omit or leave blank to include every direction, including unknowns.',
  );

/** Select whole trips before reducing their stop sequences to endpoints. */
export const getScheduleForRoute = tool('onebusaway_get_schedule_for_route', {
  title: 'Get Route Schedule',
  description:
    'Scheduled trips for a route and date (default today), summarized by stop count and endpoints. Use includeStopTimes for full sequences. Filter by directionId, then an exact tripId or any departure in a half-open GTFS-seconds interval, including intermediate stops. All matches are returned unless limit or offset is supplied. For live predictions use onebusaway_get_arrivals.',
  annotations: { readOnlyHint: true },
  input: z
    .object({
      ...tripSelectorFields,
      directionId,
      limit: z
        .number()
        .int()
        .positive()
        .optional()
        .describe('Trips per page. Defaults to 100 only when offset is supplied.'),
      offset: z
        .number()
        .int()
        .nonnegative()
        .optional()
        .describe(
          'Matching trips to skip. Defaults to zero when limit is supplied. Use nextOffset to continue.',
        ),
      includeStopTimes: z
        .boolean()
        .default(false)
        .describe(
          'Return every stop and both scheduled times for each matching trip instead of the summary.',
        ),
      routeId: oneBusAwayIdSchema.describe(
        'Raw agency-prefixed route ID (e.g. "1_100259"). Use onebusaway_find_routes or onebusaway_list_routes_for_agency to discover IDs.',
      ),
      date: z
        .union([
          z.literal(''),
          z.iso
            .date({ error: 'Expected a real calendar date as YYYY-MM-DD (e.g. "2026-05-23")' })
            .describe('A real calendar date in YYYY-MM-DD form (e.g. "2026-05-23").'),
        ])
        .optional()
        .describe(
          'Service date as YYYY-MM-DD (e.g. "2026-05-23"). Must be a real calendar date. Omit or leave blank for today.',
        ),
    })
    .superRefine(checkTripSelectors),
  output: z.object({
    timezone: z
      .string()
      .describe(
        'Validated timezone of the referenced route agency, or UTC when unavailable or invalid.',
      ),
    total: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Matching trips before paging, only on paged calls.'),
    count: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Trips on this page, only on paged calls.'),
    nextOffset: z
      .number()
      .int()
      .positive()
      .optional()
      .describe('Offset of the next page when more matches remain.'),
    selection: tripSelectionSchema
      .extend({ directionId })
      .optional()
      .describe(
        'Applied selectors and trip counts before and after local selection; absent without selectors.',
      ),
    routeId: z.string().describe('The queried route ID.'),
    routeShortName: z.string().describe('Route short name.'),
    serviceDateMs: z
      .number()
      .describe(
        'Unchanged upstream service-date marker (scheduleDate) as Unix milliseconds, identifying the route schedule service day.',
      ),
    trips: z
      .array(
        z
          .union([
            z
              .object({
                ...tripFields,
                stopCount: z
                  .number()
                  .int()
                  .nonnegative()
                  .nullable()
                  .describe('Stop count, or null if the sequence was unavailable.'),
                firstStop: z
                  .object({ ...stopFields, departureTime })
                  .nullable()
                  .describe('First scheduled stop, null for empty or missing sequences.'),
                lastStop: z
                  .object({ ...stopFields, arrivalTime })
                  .nullable()
                  .describe('Last scheduled stop, null for empty or missing sequences.'),
              })
              .describe('Trip summary.'),
            z
              .object({
                ...tripFields,
                stops: z
                  .array(
                    z
                      .object({ ...stopFields, arrivalTime, departureTime })
                      .describe('Scheduled stop.'),
                  )
                  .describe(
                    'Complete stop sequence. Unavailable sequences are empty and identified in the notice.',
                  ),
              })
              .describe('Trip with full stop times.'),
          ])
          .describe('A trip summary or full trip.'),
      )
      .describe(
        'Trips by first-seen direction, then first departure with untimed trips last. Unknown directions follow in source order.',
      ),
  }),
  errors: [
    {
      reason: 'service_date_out_of_range',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The requested service date is outside timetable coverage.',
      recovery: 'Try a date nearer today or omit date for today’s timetable.',
      retryable: false,
      thrownBy: 'service',
    },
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

  // Agent-facing context: route echo, date, and trip count.
  enrichment: {
    queriedRoute: z.string().describe('Route ID queried.'),
    date: z
      .string()
      .optional()
      .describe('Date parameter used for the schedule request, if specified.'),
    tripCount: z.number().describe('Matching trips on this date before paging.'),
    notice: z
      .string()
      .optional()
      .describe('Page guidance, empty results or missing stop sequences.'),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const {
      uncertainTripIds,
      availableDirectionIds,
      trips: matches,
      ...metadata
    } = await getOneBusAwayService().getScheduleForRoute(
      {
        routeId: input.routeId,
        ...(input.directionId?.trim() && { directionId: input.directionId }),
        ...(input.date && { date: input.date }),
        ...(input.tripId?.trim() && { tripId: input.tripId }),
        ...(input.departureFromSec !== undefined && { departureFromSec: input.departureFromSec }),
        ...(input.departureBeforeSec !== undefined && {
          departureBeforeSec: input.departureBeforeSec,
        }),
      },
      ctx,
    );
    const total = matches.length;
    const paged = input.limit !== undefined || input.offset !== undefined;
    const offset = input.offset ?? 0;
    const page = paged ? matches.slice(offset, offset + (input.limit ?? 100)) : matches;
    const end = offset + page.length;
    const result = {
      ...metadata,
      ...(paged && { total, count: page.length }),
      ...(end < total && { nextOffset: end }),
    };
    ctx.log.info('getScheduleForRoute completed', {
      routeId: input.routeId,
      tripCount: total,
    });

    ctx.enrich({
      queriedRoute: input.routeId,
      ...(input.date && { date: input.date }),
      tripCount: total,
    });
    const notices: string[] = [];
    if (uncertainTripIds) {
      notices.push(
        `Departure times unavailable for trips: ${uncertainTripIds.join(', ')}. Their match against this window is unknown.`,
      );
    } else if (availableDirectionIds) {
      notices.push(
        availableDirectionIds.length
          ? `No trips matched this direction. Known direction IDs: ${availableDirectionIds.join(', ')}. Omit directionId to include all trips.`
          : 'All trip directions are unknown. Omit directionId to include these trips.',
      );
    } else if (!total) {
      if (result.selection?.total)
        notices.push('No trips matched the applied selection in this response.');
      else
        notices.push(
          `${result.selection ? 'No trips matched. ' : ''}No trips found for route ${input.routeId}${input.date ? ` on ${input.date}` : ' today'}. Service may not operate on this date.`,
        );
    }
    if (total && !page.length)
      notices.push('The matching trip list is exhausted. Use a smaller offset.');
    if (result.nextOffset !== undefined)
      notices.push(`Continue with offset=${result.nextOffset} and the same date and selectors.`);

    const missing: string[] = [];
    const trips = page.map(({ stops, stopTimesUnavailable, ...trip }) => {
      if (input.includeStopTimes) {
        if (stopTimesUnavailable) missing.push(trip.tripId);
        return { ...trip, stops };
      }
      const first = stops[0];
      const last = stops.at(-1);
      return {
        ...trip,
        stopCount: stopTimesUnavailable ? null : stops.length,
        firstStop: first
          ? { stopId: first.stopId, stopName: first.stopName, departureTime: first.departureTime }
          : null,
        lastStop: last
          ? { stopId: last.stopId, stopName: last.stopName, arrivalTime: last.arrivalTime }
          : null,
      };
    });
    if (missing.length) notices.push(`Stop times unavailable for trips: ${missing.join(', ')}.`);
    if (notices.length) ctx.enrich.notice(notices.join(' '));
    return { ...result, trips };
  },

  format: (result) => {
    const serviceDateStr = formatEpoch(result.serviceDateMs, result.timezone, 'date');
    const lines: string[] = [
      heading('##', `Schedule for Route ${result.routeShortName} (${result.routeId})`),
      `**Timezone:** ${inline(result.timezone)}`,
      `**Service date:** ${serviceDateStr} (${result.serviceDateMs})`,
      `**Trips:** ${result.count ?? result.trips.length}`,
    ];
    if (result.total !== undefined) lines.push(`**Total matches:** ${result.total}`);
    if (result.nextOffset !== undefined) lines.push(`**nextOffset:** ${result.nextOffset}`);
    if (result.selection) lines.push(renderSelection(result.selection));
    for (const t of result.trips) {
      lines.push(
        '',
        heading('###', `Trip ${t.tripId} → ${t.tripHeadsign} (serviceId: ${t.serviceId})`),
      );
      lines.push(`**Direction ID:** ${orNone(t.directionId)}`);
      if ('stops' in t) {
        const first = t.stops[0];
        const last = t.stops.at(-1);
        if (first && last) {
          lines.push(
            `Departs ${inline(first.stopName)} at ${clock(first.departureTime, false)}, arrives ${inline(last.stopName)} at ${clock(last.arrivalTime, false)} — ${t.stops.length} stops`,
          );
        } else lines.push('No stop times listed.');
        for (const s of t.stops) {
          lines.push(
            `- ${clock(s.arrivalTime)} ${inline(s.stopName)} (${inline(s.stopId)}) dep ${clock(s.departureTime)}`,
          );
        }
      } else if (t.firstStop && t.lastStop) {
        const { firstStop: first, lastStop: last } = t;
        lines.push(
          `Departs ${inline(first.stopName)} (${inline(first.stopId)}) at ${clock(first.departureTime)}, arrives ${inline(last.stopName)} (${inline(last.stopId)}) at ${clock(last.arrivalTime)} — ${t.stopCount} ${t.stopCount === 1 ? 'stop' : 'stops'}`,
        );
      } else {
        lines.push(
          t.stopCount === null
            ? 'Stop count unknown. Endpoints unavailable.'
            : '0 stops. No endpoints.',
        );
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
