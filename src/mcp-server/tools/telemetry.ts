/**
 * @fileoverview Prediction, report and schedule deviation fields shared by vehicle, arrival and trip tools.
 * @module mcp-server/tools/telemetry
 */

import { z } from '@cyanheads/mcp-ts-core';
import { EMPTY, formatEpoch } from '@/mcp-server/tools/format-helpers.js';

/** An estimate may be available even when the vehicle has never reported coordinates. */
export const vehicleCoordinates = z.object({
  lat: z.number().describe('Vehicle latitude.'),
  lon: z.number().describe('Vehicle longitude.'),
});

/** The last reported coordinates are distinct from the extrapolated position. */
export const lastKnownLocation = vehicleCoordinates
  .nullable()
  .describe('Last reported vehicle coordinates, or null if unavailable.');

/** The prediction flag and current vehicle deviation can describe different trips on a block. */
export const telemetryFields = {
  predicted: z
    .boolean()
    .describe(
      'True when a real-time prediction is available. A prediction does not establish a location report.',
    ),
  lastLocationUpdateTime: z
    .number()
    .nullable()
    .describe('Last vehicle location report in Unix milliseconds, or null if unavailable.'),
  scheduleDeviation: z
    .number()
    .nullable()
    .describe(
      'Current vehicle deviation in seconds, positive for late and negative for early. Null without a predicted vehicle status and a reported deviation.',
    ),
};

/** Pass both fields from the same row to select a specific trip occurrence. */
export const tripServiceDate = z
  .number()
  .nullable()
  .describe(
    'Service-day midnight in Unix milliseconds, or null if unknown. Pass with tripId to onebusaway_get_trip when available.',
  );

/** Compare vehicle reports against the provider clock, even across local dates. */
export const snapshotTime = z
  .number()
  .nullable()
  .describe('OneBusAway response time in Unix milliseconds, or null if unavailable.');

/** Keep arrival clocks compact. Older vehicle reports need the local date as well. */
export function reportTime(
  ms: number | null,
  timezone: string,
  kind: 'time' | 'datetime' = 'time',
): string {
  return ms == null ? EMPTY : `${formatEpoch(ms, timezone, kind)} (${ms})`;
}

/** Preserve exact seconds alongside rounded minutes. */
export function deviation(seconds: number | null): string {
  if (seconds == null) return EMPTY;
  if (seconds === 0) return 'on time (0s)';
  return `${Math.round(Math.abs(seconds) / 60)} min ${seconds > 0 ? 'late' : 'early'} (${seconds}s)`;
}
