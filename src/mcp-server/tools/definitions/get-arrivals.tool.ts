/**
 * @fileoverview Real-time arrivals and departures at a stop.
 * @module mcp-server/tools/definitions/get-arrivals.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import {
  applyArrivalWindow,
  arrivalSchema,
  arrivalsInput,
  emptyWindowAdvice,
  noteMissingAlerts,
  renderArrival,
} from '@/mcp-server/tools/arrivals-shared.js';
import { heading, noticeTrailer, orNone } from '@/mcp-server/tools/format-helpers.js';
import { reportTime } from '@/mcp-server/tools/telemetry.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const getArrivals = tool('onebusaway_get_arrivals', {
  title: 'Get Real-Time Arrivals',
  description:
    'Real-time arrivals and departures at a stop. Check status for cancellation and departureEnabled for trip endings. Compare predicted and scheduled times at this stop separately from the current vehicle deviation. Vehicle positions can be estimates. Use tripId and serviceDateMs when available for onebusaway_get_trip. Includes active service alerts. Stop IDs use agency-prefixed format: {agencyId}_{localId} (e.g. "1_75403").',
  annotations: { readOnlyHint: true },
  input: arrivalsInput,
  output: z.object({
    timezone: z
      .string()
      .describe(
        'Validated timezone of the queried stop agency, or UTC when unavailable or invalid.',
      ),
    stopId: z.string().describe('The queried stop ID.'),
    stopName: z.string().describe('Stop name.'),
    currentTime: z
      .number()
      .describe('Server time as Unix milliseconds, for computing countdown timers.'),
    arrivals: z
      .array(arrivalSchema)
      .describe('Arrivals and departures at this stop within the requested time window.'),
    situations: z
      .array(
        z
          .object({
            id: z.string().describe('Situation ID.'),
            timezone: z
              .string()
              .describe('Validated timezone shared by all affected scopes, otherwise UTC.'),
            summary: z.string().describe('Short summary of the service alert.'),
            description: z
              .string()
              .nullable()
              .describe('Longer description of the service alert, or null.'),
          })
          .describe('A single active service alert.'),
      )
      .describe(
        'Resolved service alerts on the stop or its arrivals, each listed once. See notice for unresolved IDs.',
      ),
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

  // Agent-facing context: arrival count, time window echo, and empty-result guidance.
  enrichment: {
    queriedStop: z.string().describe('Stop ID queried.'),
    count: z.number().describe('Number of arrivals in the time window.'),
    windowMinutes: z
      .object({
        before: z.number().describe('Minutes before current time included.'),
        after: z.number().describe('Minutes after current time included.'),
      })
      .describe('Time window used for the arrivals query.'),
    notice: z
      .string()
      .optional()
      .describe(
        'Applied input reductions, unresolved alert IDs and guidance when no arrivals were found.',
      ),
  },

  enrichmentTrailer: {
    ...noticeTrailer,
    windowMinutes: {
      render: (w) => `**Window:** −${w.before} min / +${w.after} min`,
    },
  },

  async handler(input, ctx) {
    const notices: string[] = [];
    const window = applyArrivalWindow(input, ctx, notices);
    const { unresolvedSituationIds, ...result } = await getOneBusAwayService().getArrivals(
      window,
      ctx,
    );
    ctx.log.info('getArrivals completed', {
      stopId: input.stopId,
      count: result.arrivals.length,
      situations: result.situations.length,
    });

    ctx.enrich({
      queriedStop: input.stopId,
      count: result.arrivals.length,
      windowMinutes: { before: window.minutesBefore, after: window.minutesAfter },
    });
    noteMissingAlerts(unresolvedSituationIds, notices);
    if (result.arrivals.length === 0) {
      notices.push(
        `No arrivals found at ${input.stopId} between ${window.minutesBefore} minutes ago and ${window.minutesAfter} minutes from now. ${emptyWindowAdvice(window.minutesAfter)}`,
      );
    }
    if (notices.length > 0) ctx.enrich.notice(notices.join(' '));

    return result;
  },

  format: (result) => {
    const lines: string[] = [
      heading('##', `Arrivals at ${result.stopName} (${result.stopId})`),
      `**Current time:** ${reportTime(result.currentTime, result.timezone)}`,
      `**Timezone:** ${inline(result.timezone)}`,
      `**Arrivals:** ${result.arrivals.length}`,
    ];

    if (result.arrivals.length === 0) {
      lines.push('\n_No arrivals in the requested time window._');
    } else {
      for (const a of result.arrivals) lines.push(...renderArrival(a, result.timezone));
    }

    if (result.situations.length > 0) {
      lines.push('\n## Service Alerts');
      for (const s of result.situations) {
        lines.push('', heading('###', `${s.summary} (${s.id})`));
        lines.push(`**Description:** ${orNone(s.description)}`);
        lines.push(`**Timezone:** ${inline(s.timezone)}`);
      }
    }

    return [{ type: 'text', text: lines.join('\n') }];
  },
});
