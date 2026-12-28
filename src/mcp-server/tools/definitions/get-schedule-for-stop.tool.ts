/**
 * @fileoverview Full-day timetable for a stop.
 * @module mcp-server/tools/definitions/get-schedule-for-stop.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { formatEpoch, heading, noticeTrailer } from '@/mcp-server/tools/format-helpers.js';
import {
  checkStopSelectors,
  renderSelection,
  stopSelectionSchema,
  stopSelectorFields,
} from '@/mcp-server/tools/schedule-selection.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const getScheduleForStop = tool('onebusaway_get_schedule_for_stop', {
  title: 'Get Stop Schedule',
  description:
    'Scheduled stop times by route and direction for a date (default today). Trips can end here. Check lastStop in onebusaway_get_schedule_for_route to identify them. Optionally filter by routeId and a half-open Unix-millisecond interval. Selection includes counts before and after filtering. Without selectors, returns the complete mapped schedule with no default cap. For live predictions, use onebusaway_get_arrivals instead.',
  annotations: { readOnlyHint: true },
  input: z
    .object({
      ...stopSelectorFields,
      stopId: oneBusAwayIdSchema.describe(
        'Agency-prefixed stop ID (e.g. "1_75403"). Use onebusaway_find_stops or onebusaway_search_stops to discover IDs.',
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
          'Service date as YYYY-MM-DD (e.g. "2026-05-23"). Must be a real calendar date. Omit or leave blank for today in the agency\'s timezone.',
        ),
    })
    .superRefine(checkStopSelectors),
  output: z.object({
    timezone: z
      .string()
      .describe(
        'Stop agency timezone. If its agency reference is absent, use the common valid timezone of all scheduled routes before selection. Otherwise fall back to UTC.',
      ),
    selection: stopSelectionSchema
      .optional()
      .describe(
        'Applied selectors and stop-time counts before and after local selection; absent without selectors.',
      ),
    stopId: z.string().describe('The queried stop ID.'),
    stopName: z.string().describe('Stop name.'),
    serviceDateMs: z
      .number()
      .describe(
        'Unchanged upstream schedule-date marker in Unix milliseconds: query time when date is omitted or blank, instance-local midnight for an explicit date.',
      ),
    routes: z
      .array(
        z
          .object({
            routeId: z
              .string()
              .describe(
                'Route ID for follow-up onebusaway_get_route or onebusaway_get_schedule_for_route calls.',
              ),
            routeShortName: z.string().describe('Route short name.'),
            directions: z
              .array(
                z
                  .object({
                    tripHeadsign: z.string().describe('Destination sign text.'),
                    departures: z
                      .array(
                        z
                          .object({
                            scheduledDepartureTime: z
                              .number()
                              .describe(
                                'Scheduled stop time in Unix milliseconds, including trips ending here.',
                              ),
                            tripId: z
                              .string()
                              .describe('Trip ID for follow-up onebusaway_get_trip calls.'),
                          })
                          .describe('A single scheduled stop time.'),
                      )
                      .describe(
                        'Scheduled stop times for this direction, including trips ending here.',
                      ),
                  })
                  .describe('A service direction at this stop.'),
              )
              .describe('Service directions for this route at this stop.'),
          })
          .describe('A route with its scheduled times at this stop.'),
      )
      .describe('All routes with scheduled times at this stop on this date.'),
  }),
  errors: [
    {
      reason: 'stop_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Stop ID does not exist on this instance.',
      recovery:
        'Search for the stop with onebusaway_find_stops or onebusaway_search_stops to get a valid ID.',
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

  // Agent-facing context: stop echo, date, and route count.
  enrichment: {
    queriedStop: z.string().describe('Stop ID queried.'),
    date: z
      .string()
      .optional()
      .describe('Date parameter used for the schedule request, if specified.'),
    routeCount: z
      .number()
      .describe('Number of routes with scheduled times at this stop on this date.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Guidance when no routes were found — e.g. no service on weekends or holiday schedule in effect.',
      ),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const result = await getOneBusAwayService().getScheduleForStop(
      {
        stopId: input.stopId,
        ...(input.date && { date: input.date }),
        ...(input.routeId?.trim() && { routeId: input.routeId }),
        ...(input.departureFromMs !== undefined && { departureFromMs: input.departureFromMs }),
        ...(input.departureBeforeMs !== undefined && {
          departureBeforeMs: input.departureBeforeMs,
        }),
      },
      ctx,
    );
    ctx.log.info('getScheduleForStop completed', {
      stopId: input.stopId,
      routeCount: result.routes.length,
    });

    ctx.enrich({
      queriedStop: input.stopId,
      ...(input.date && { date: input.date }),
      routeCount: result.routes.length,
    });
    if (result.routes.length === 0) {
      const notices: string[] = [];
      if (result.selection)
        notices.push('No stop times matched the applied selection in this response.');
      if (!result.selection?.total) {
        notices.push(
          `No scheduled stop times for stop ${input.stopId}${input.date ? ` on ${input.date}` : ' today'}. Service may not operate on this date.`,
        );
        if (input.date)
          notices.push('The date may also be outside timetable coverage. Try a date nearer today.');
      }
      ctx.enrich.notice(notices.join(' '));
    }

    return result;
  },

  format: (result) => {
    const serviceDateStr = formatEpoch(result.serviceDateMs, result.timezone, 'date');
    const lines: string[] = [
      heading('##', `Schedule for ${result.stopName} (${result.stopId})`),
      `**Timezone:** ${inline(result.timezone)}`,
      `**Service date:** ${serviceDateStr} (${result.serviceDateMs})`,
      `**Routes:** ${result.routes.length}`,
    ];
    if (result.selection) lines.push(renderSelection(result.selection));
    for (const r of result.routes) {
      lines.push('', heading('###', `Route ${r.routeShortName} (${r.routeId})`));
      for (const dir of r.directions) {
        lines.push(`**→ ${inline(dir.tripHeadsign)}** (${dir.departures.length} stop times)`);
        const times = dir.departures.map(
          (d) =>
            `${formatEpoch(d.scheduledDepartureTime, result.timezone)} (${d.scheduledDepartureTime}) [${inline(d.tripId)}]`,
        );
        lines.push(times.join(', '));
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
