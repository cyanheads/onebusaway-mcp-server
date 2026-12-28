/**
 * @fileoverview Interpret timetable and trip failures delivered inside successful HTTP responses.
 * @module services/onebusaway/timetable-response
 */

import {
  type McpError,
  notFound,
  serviceUnavailable,
  validationError,
} from '@cyanheads/mcp-ts-core/errors';

/** Both 510 variants come from ScheduleForRouteAction. Only one carries a timetable. */
export function isMissingTimetable(
  response: { code?: number; text?: string; data?: unknown } | null,
  kind: 'route' | 'stop' | 'trip',
): boolean {
  if (response?.code === 404) return true;
  if (kind === 'route' && response?.code === 510) {
    if (response.text === 'ServiceDateOutOfRange')
      throw validationError('The requested date falls outside OneBusAway’s timetable coverage.', {
        reason: 'service_date_out_of_range',
        retryable: false,
      });
    if (response.text === 'NoServiceThatDay' && response.data) return false;
  }
  if (response?.code !== undefined && response.code !== 200)
    throw serviceUnavailable('OneBusAway returned an unrecognized timetable error.');
  // Some instances return null instead of a 404 for an unknown ID.
  return !response?.data;
}

/** Recovery for a trip ID and service date that could not be resolved together. */
export const datedTripRecovery =
  'Use tripId and serviceDateMs (Unix milliseconds) from the same arrival or vehicle row, or omit serviceDateMs and check the returned serviceDateMs. For a completed trip, call onebusaway_get_schedule_for_route with its routeId, date (YYYY-MM-DD), tripId and includeStopTimes set to true.';

/** Preserve the trip lookup reason without attributing the miss to either input alone. */
export function datedTripNotFound(tripId: string, serviceDateMs: number): McpError {
  return notFound(`No trip found for tripId "${tripId}" and serviceDateMs ${serviceDateMs}.`, {
    reason: 'trip_not_found',
    id: tripId,
    serviceDateMs,
    recovery: { hint: datedTripRecovery },
  });
}
