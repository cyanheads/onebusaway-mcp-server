/**
 * @fileoverview Input schema, arrival output schema, and arrival rendering shared by
 *   onebusaway_get_arrivals and onebusaway_get_stop_context — both are served by the
 *   same arrivals-and-departures-for-stop request, so they take identical inputs and
 *   report arrivals in one shape.
 * @module mcp-server/tools/arrivals-shared
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import {
  coordsOrNone,
  formatEpoch,
  heading,
  listOrNone,
  orNone,
} from '@/mcp-server/tools/format-helpers.js';
import { applyReadLimit, readCaps, readLimit } from '@/mcp-server/tools/read-limits.js';
import {
  deviation,
  lastKnownLocation,
  reportTime,
  telemetryFields,
  tripServiceDate,
  vehicleCoordinates,
} from '@/mcp-server/tools/telemetry.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';

/**
 * Stop and time window. The bounds keep the window inside what OneBusAway computes
 * correctly (it binds both to a 32-bit int with no validation, so negatives shift
 * the window and large values overflow) and the response a readable size.
 */
export const arrivalsInput = z.object({
  stopId: oneBusAwayIdSchema.describe(
    'Agency-prefixed stop ID (e.g. "1_75403" for Metro Transit stop 75403). Use onebusaway_find_stops or onebusaway_search_stops to discover IDs.',
  ),
  minutesBefore: readLimit(
    z.number().min(0),
    readCaps.minutesBefore,
    5,
    `Include arrivals that departed up to this many minutes ago. Nonnegative integer, default 5, applied cap ${readCaps.minutesBefore}.`,
    true,
  ),
  minutesAfter: readLimit(
    z.number().min(0),
    readCaps.minutesAfter,
    35,
    `Include arrivals expected within the next N minutes. Nonnegative integer, default 35, applied cap ${readCaps.minutesAfter}. For a longer horizon, use onebusaway_get_schedule_for_stop.`,
    true,
  ),
});

/** Both arrival tools keep alert IDs that the provider failed to resolve in a single notice. */
export function noteMissingAlerts(ids: readonly string[], notices: string[]): void {
  if (ids.length === 0) return;
  notices.push(
    `Alert ID${ids.length > 1 ? 's' : ''} ${ids.join(', ')} ${ids.length > 1 ? 'were' : 'was'} referenced at this stop but missing from the response — fetch with onebusaway_get_alert.`,
  );
}

/** Apply both limits before dispatch and before reporting the queried window. */
export function applyArrivalWindow(
  input: z.output<typeof arrivalsInput>,
  ctx: Pick<Context, 'log'>,
  notices: string[],
) {
  return {
    stopId: input.stopId,
    minutesBefore: applyReadLimit(
      'minutesBefore',
      input.minutesBefore,
      readCaps.minutesBefore,
      ctx,
      notices,
    ),
    minutesAfter: applyReadLimit(
      'minutesAfter',
      input.minutesAfter,
      readCaps.minutesAfter,
      ctx,
      notices,
    ),
  };
}

/** Both tools resolve the same union of references from one response. */
export const alertCoverage =
  'Resolved alerts referenced by the stop or by returned arrivals, each listed once. Other arrivals can carry additional alerts. See notice for unresolved IDs.';

/** Suggest a wider window only when the caller can still raise minutesAfter. */
export function emptyWindowAdvice(minutesAfter: number): string {
  const schedule = 'onebusaway_get_schedule_for_stop for scheduled service on this date';
  const advice =
    minutesAfter < readCaps.minutesAfter
      ? `Try increasing minutesAfter (up to ${readCaps.minutesAfter}), or check ${schedule}.`
      : `minutesAfter is at its maximum of ${readCaps.minutesAfter}. Check ${schedule}.`;
  return `${advice} This window misses alerts attached only to arrivals. Try onebusaway_list_alerts where supported.`;
}

/** One arrival or departure at the queried stop. */
export const arrivalSchema = z
  .object({
    routeShortName: z.string().describe('Route short name (e.g. "44").'),
    tripHeadsign: z.string().describe('Destination sign text (e.g. "Downtown Seattle").'),
    ...telemetryFields,
    status: z
      .string()
      .nullable()
      .describe(
        'Provider status for this arrival, or null if missing. Check for cancellation before using the times.',
      ),
    serviceDateMs: tripServiceDate,
    stopSequence: z
      .number()
      .nullable()
      .describe(
        'Zero-based visit index in onebusaway_get_trip schedule for this trip and service day, or null if unknown. Distinct from GTFS stop_sequence.',
      ),
    arrivalEnabled: z
      .boolean()
      .nullable()
      .describe(
        'False at the start of this trip. Null when unknown. Does not indicate drop-off permissions.',
      ),
    departureEnabled: z
      .boolean()
      .nullable()
      .describe(
        'False at the end of this trip. Null when unknown. Does not indicate pickup permissions.',
      ),
    scheduledDepartureTime: z
      .number()
      .nullable()
      .describe(
        'Scheduled departure in Unix milliseconds, or null if unavailable. May be present even at the last stop.',
      ),
    predictedDepartureTime: z
      .number()
      .nullable()
      .describe(
        'Predicted departure in Unix milliseconds, or null without a prediction or at the last stop.',
      ),
    lastKnownLocation,
    predictedArrivalTime: z
      .number()
      .nullable()
      .describe('Predicted arrival time as Unix milliseconds. Null when predicted=false.'),
    scheduledArrivalTime: z.number().describe('Scheduled arrival time as Unix milliseconds.'),
    vehicleId: z.string().nullable().describe('Vehicle ID if known, or null.'),
    vehiclePosition: vehicleCoordinates
      .nullable()
      .describe('Vehicle position, possibly estimated, or null when unavailable.'),
    stopsAway: z
      .number()
      .nullable()
      .describe(
        'Queried stop block sequence minus the next stop block sequence, or null when absent. Upstream can also report 0 when unavailable.',
      ),
    tripId: z.string().describe('Trip ID for follow-up onebusaway_get_trip calls.'),
    routeId: z.string().describe('Route ID for follow-up route calls.'),
    situationIds: z
      .array(z.string())
      .describe('IDs of active service alerts affecting this arrival.'),
  })
  .describe('A single arrival or departure at this stop.');

type Arrival = z.infer<typeof arrivalSchema>;

/** Markdown lines for one arrival, opening with its `### Route …` heading. */
export function renderArrival(a: Arrival, timezone: string): string[] {
  const arrivalTime = a.predictedArrivalTime ?? a.scheduledArrivalTime;
  const canceled = a.status === 'CANCELED' || a.status === 'cancelled';
  const lines = [
    '',
    heading('###', `Route ${a.routeShortName} → ${a.tripHeadsign}`),
    `**Status:** ${orNone(a.status)}`,
    canceled
      ? '**Trip canceled**'
      : `**Arrives:** ${formatEpoch(arrivalTime, timezone)}${a.predictedArrivalTime == null ? ' (scheduled)' : ''}`,
    `**Scheduled:** ${reportTime(a.scheduledArrivalTime, timezone)}`,
  ];
  if (a.arrivalEnabled === false) lines.push('Trip starts at this stop.');
  if (a.departureEnabled === false) lines.push('Trip ends at this stop.');
  lines.push(
    `**Arrival enabled:** ${a.arrivalEnabled ?? 'unknown'} | **Departure enabled:** ${a.departureEnabled ?? 'unknown'}`,
    `**Scheduled departure:** ${reportTime(a.scheduledDepartureTime, timezone)}`,
    `**Predicted departure:** ${reportTime(a.predictedDepartureTime, timezone)}`,
    `**Service date (Unix ms):** ${orNone(a.serviceDateMs)} | **Stop sequence:** ${orNone(a.stopSequence)}`,
  );
  lines.push(`**Predicted:** ${reportTime(a.predictedArrivalTime, timezone)}`);
  if (a.predictedArrivalTime != null) {
    const seconds = (a.predictedArrivalTime - a.scheduledArrivalTime) / 1000;
    lines.push(`**Predicted arrival deviation:** ${deviation(seconds)}`);
  }
  lines.push(`**Trip ID:** ${inline(a.tripId)} | **Route ID:** ${inline(a.routeId)}`);
  lines.push(
    `**Block stop sequence offset:** ${orNone(a.stopsAway)}${a.stopsAway === 0 ? ' (may be unavailable)' : ''}`,
  );
  lines.push(`**Vehicle:** ${orNone(a.vehicleId)}`);
  lines.push(`**Vehicle position:** ${coordsOrNone(a.vehiclePosition)}`);
  lines.push(`**Alerts:** ${listOrNone(a.situationIds)}`);
  lines.push(`**Real-time prediction:** ${a.predicted}`);
  lines.push(`**Last known location:** ${coordsOrNone(a.lastKnownLocation)}`);
  lines.push(`**Last location update:** ${reportTime(a.lastLocationUpdateTime, timezone)}`);
  lines.push(`**Current vehicle deviation:** ${deviation(a.scheduleDeviation)}`);
  return lines;
}
