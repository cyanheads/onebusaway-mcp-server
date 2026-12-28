/**
 * @fileoverview Real-time status and stop sequence for an active trip.
 * @module mcp-server/tools/definitions/get-trip.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import {
  coordsOrNone,
  fmtTimeSec,
  heading,
  listOrNone,
  noticeTrailer,
  orNone,
} from '@/mcp-server/tools/format-helpers.js';
import {
  deviation,
  lastKnownLocation,
  reportTime,
  snapshotTime,
  telemetryFields,
  vehicleCoordinates,
} from '@/mcp-server/tools/telemetry.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';
import { datedTripRecovery } from '@/services/onebusaway/timetable-response.js';

export const getTrip = tool('onebusaway_get_trip', {
  title: 'Get Trip Status',
  description:
    'Get the requested trip’s stop sequence and the vehicle status reported for its block. The status may describe a different active trip in the same block. Only apply the status to the requested trip when activeTripId matches. Positions may be estimated. Use tripId from an arrival, vehicle or schedule.',
  annotations: { readOnlyHint: true },
  input: z.object({
    tripId: oneBusAwayIdSchema.describe(
      'Raw trip ID from an arrivals response or schedule lookup.',
    ),
    serviceDateMs: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        'Service date as Unix milliseconds (midnight local time) — a non-negative integer. Pass serviceDateMs from the same arrival or vehicle row as tripId when available. If omitted, OneBusAway selects a run. Always check the returned serviceDateMs.',
      ),
    includeSchedule: z
      .boolean()
      .default(true)
      .describe('Whether to include the full stop sequence with times. Defaults to true.'),
  }),
  output: z.object({
    currentTime: snapshotTime,
    timezone: z
      .string()
      .describe('Validated timezone of the trip route agency, or UTC when unavailable or invalid.'),
    tripId: z.string().describe('The queried trip ID.'),
    routeId: z
      .string()
      .nullable()
      .describe('Route ID of the requested trip, or null when unreferenced.'),
    serviceDateMs: z
      .number()
      .nullable()
      .describe(
        'Service date reported for the requested trip in Unix milliseconds, or null when absent.',
      ),
    routeShortName: z.string().describe('Route short name (e.g. "44").'),
    tripHeadsign: z.string().describe('Destination sign text.'),
    blockId: z
      .string()
      .nullable()
      .describe(
        'Block ID grouping this trip with the others the same vehicle runs back-to-back. Pass to onebusaway_get_block for the full block schedule. Null when the trip has no block.',
      ),
    status: z
      .object({
        activeTripId: z
          .string()
          .nullable()
          .describe('Trip ID described by this vehicle status, or null when unavailable.'),
        blockTripSequence: z
          .number()
          .nullable()
          .describe('Sequence of the active trip within the block, or null when unavailable.'),
        phase: z
          .string()
          .describe(
            'Current journey phase (e.g. "in_progress", "layover_before", "layover_during").',
          ),
        ...telemetryFields,
        lastKnownLocation,
        status: z
          .string()
          .nullable()
          .describe(
            'Raw status of the active trip, or null if unavailable. A cancellation belongs to activeTripId.',
          ),
        position: vehicleCoordinates
          .nullable()
          .describe('Vehicle position, possibly estimated, or null when unavailable.'),
        nextStop: z.string().nullable().describe('Stop ID of the next stop, or null.'),
        closestStop: z.string().nullable().describe('Stop ID of the closest stop, or null.'),
        vehicleId: z.string().nullable().describe('Vehicle ID if known, or null.'),
        lastUpdateTime: z
          .number()
          .nullable()
          .describe(
            'Last vehicle update of any kind as Unix milliseconds, or null if unavailable.',
          ),
      })
      .describe('Real-time vehicle status attributed to activeTripId when available.'),
    schedule: z
      .array(
        z
          .object({
            stopId: z.string().describe('Stop ID.'),
            stopName: z.string().describe('Stop name.'),
            arrivalTime: z
              .number()
              .describe('Scheduled arrival time as seconds from midnight (GTFS format).'),
            departureTime: z
              .number()
              .describe('Scheduled departure time as seconds from midnight (GTFS format).'),
            distanceAlongTripMeters: z
              .number()
              .describe('Distance along the trip to this stop, in meters.'),
          })
          .describe('A scheduled stop time along this trip.'),
      )
      .nullable()
      .describe(
        'Full stop sequence with times for the requested trip, or null if includeSchedule=false.',
      ),
    situations: z.array(z.string()).describe('Active situation IDs affecting this trip.'),
  }),
  errors: [
    {
      reason: 'trip_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Trip ID not found or not active for the service date.',
      recovery: datedTripRecovery,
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
      .describe(
        'Attribution when the vehicle status describes another trip or its trip ID is unavailable.',
      ),
  },

  enrichmentTrailer: noticeTrailer,

  async handler(input, ctx) {
    const result = await getOneBusAwayService().getTrip(
      {
        tripId: input.tripId,
        ...(input.serviceDateMs != null && { serviceDate: input.serviceDateMs }),
        includeSchedule: input.includeSchedule,
      },
      ctx,
    );
    ctx.log.info('getTrip completed', { tripId: input.tripId });
    const activeTripId = result.status.activeTripId;
    if (activeTripId === null) {
      ctx.enrich.notice('OneBusAway did not identify the trip described by this vehicle status.');
    } else if (activeTripId !== result.tripId) {
      ctx.enrich.notice(
        `Vehicle status describes active trip ${activeTripId}. The requested trip is ${result.tripId}.`,
      );
    }
    return result;
  },

  format: (result) => {
    const s = result.status;
    const lines: string[] = [
      heading('##', `Route ${result.routeShortName} → ${result.tripHeadsign}`),
      `**Trip ID:** ${inline(result.tripId)}`,
      `**Route ID:** ${inline(result.routeId ?? 'unknown')}`,
      `**Service date (Unix ms):** ${result.serviceDateMs ?? 'unknown'}`,
      `**Timezone:** ${inline(result.timezone)}`,
      `**Current time:** ${reportTime(result.currentTime, result.timezone, 'datetime')}`,
      '\n## Vehicle status',
      `**Active trip ID:** ${orNone(s.activeTripId)}`,
      `**Block trip sequence:** ${orNone(s.blockTripSequence)}`,
      `**Phase:** ${inline(s.phase)} | **Predicted:** ${s.predicted}`,
      `**Active trip status:** ${orNone(s.status)}`,
      `**Schedule deviation:** ${deviation(s.scheduleDeviation)}`,
      `**Last known location:** ${coordsOrNone(s.lastKnownLocation)}`,
      `**Last location update:** ${reportTime(s.lastLocationUpdateTime, result.timezone, 'datetime')}`,
    ];

    lines.push(`**Block:** ${orNone(result.blockId)}`);
    lines.push(`**Vehicle:** ${orNone(s.vehicleId)}`);
    lines.push(`**Position:** ${coordsOrNone(s.position)}`);
    lines.push(`**Next stop:** ${orNone(s.nextStop)}`);
    lines.push(`**Closest stop:** ${orNone(s.closestStop)}`);
    lines.push(`**Last update:** ${reportTime(s.lastUpdateTime, result.timezone, 'datetime')}`);

    if (result.situations.length > 0) {
      lines.push(`**Active alerts:** ${listOrNone(result.situations)}`);
    }

    if (result.schedule && result.schedule.length > 0) {
      lines.push('', heading('##', `Stop Sequence for ${result.tripId}`));
      for (const st of result.schedule) {
        lines.push(
          `- **${inline(st.stopName)}** (${inline(st.stopId)}) — arr ${fmtTimeSec(st.arrivalTime)} [${st.arrivalTime}s], dep ${fmtTimeSec(st.departureTime)} [${st.departureTime}s] | dist ${st.distanceAlongTripMeters}m`,
        );
      }
    } else {
      lines.push('**Schedule:** none');
    }

    return [{ type: 'text', text: lines.join('\n') }];
  },
});
