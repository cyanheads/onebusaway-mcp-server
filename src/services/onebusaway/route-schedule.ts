/**
 * @fileoverview Join route timetable metadata and order service within directions.
 * @module services/onebusaway/route-schedule
 */

import type OnebusawaySDK from 'onebusaway-sdk';
import type { RouteScheduleTrip } from './types.js';

type Group = OnebusawaySDK.ScheduleForRouteRetrieveResponse.Data.Entry.StopTripGrouping;
type GroupTrip = NonNullable<Group['tripsWithStopTimes']>[number];
type LegacyTrip = {
  id: string;
  tripHeadsign?: string;
  serviceId?: string;
  routeShortName?: string;
};

/** The SDK omits legacy entry fields and the schedule response's reference tables. */
export type RouteScheduleData = {
  entry: OnebusawaySDK.ScheduleForRouteRetrieveResponse.Data.Entry & {
    stops?: Array<{ id: string; name: string }>;
    trips?: LegacyTrip[];
  };
  references?: {
    agencies?: Array<{ id: string; timezone?: string }>;
    routes?: Array<{
      id: string;
      agencyId?: string;
      shortName?: string;
      nullSafeShortName?: string;
    }>;
    stops?: Array<{ id: string; name?: string }>;
    trips?: Array<{ id: string; tripHeadsign?: string; serviceId?: string; directionId?: string }>;
  };
};

/** Keep GTFS seconds past midnight intact. Untimed trips follow all timed trips. */
function departure(trip: RouteScheduleTrip): number {
  return trip.stops[0]?.departureTime ?? Number.POSITIVE_INFINITY;
}

/** Enumerate scheduled occurrences only. References supply metadata, never extra trips. */
export function mapRouteTrips({ entry, references }: RouteScheduleData): RouteScheduleTrip[] {
  const referenceStops = new Map(references?.stops?.map((stop) => [stop.id, stop.name]));
  const referenceTrips = new Map(references?.trips?.map((trip) => [trip.id, trip]));
  const legacyStops = new Map(entry.stops?.map((stop) => [stop.id, stop.name]));
  const directions = new Map<string, RouteScheduleTrip[]>();
  const unresolved: RouteScheduleTrip[] = [];

  function add(tripId: string, group?: Group, row?: GroupTrip, legacy?: LegacyTrip) {
    const ref = referenceTrips.get(tripId);
    const times = row?.stopTimes;
    const directionId =
      group?.directionId?.toString().trim() || ref?.directionId?.toString().trim() || null;
    const trip: RouteScheduleTrip = {
      tripId,
      directionId,
      tripHeadsign: ref?.tripHeadsign || legacy?.tripHeadsign || group?.tripHeadsigns?.[0] || '',
      serviceId: ref?.serviceId || legacy?.serviceId || times?.[0]?.serviceId || '',
      ...(!times && { stopTimesUnavailable: true }),
      stops: (times ?? []).map(({ stopId, arrivalTime, departureTime }) => ({
        stopId,
        stopName: referenceStops.get(stopId) || legacyStops.get(stopId) || stopId,
        arrivalTime: arrivalTime ?? null,
        departureTime: departureTime ?? null,
      })),
    };
    if (directionId === null) unresolved.push(trip);
    else {
      const bucket = directions.get(directionId);
      if (bucket) bucket.push(trip);
      else directions.set(directionId, [trip]);
    }
  }

  const legacy = entry.trips;
  const byId = new Map<string, { group: Group; row: GroupTrip }>();
  for (const group of entry.stopTripGroupings ?? []) {
    for (const row of group.tripsWithStopTimes ?? []) {
      if (legacy?.length) byId.set(row.tripId, { group, row });
      else add(row.tripId, group, row);
    }
  }
  for (const trip of legacy ?? []) {
    const match = byId.get(trip.id);
    add(trip.id, match?.group, match?.row, trip);
  }

  // Map iteration preserves the first direction encountered in the active enumeration.
  const ordered: RouteScheduleTrip[] = [];
  for (const bucket of directions.values()) {
    bucket.sort((a, b) => departure(a) - departure(b));
    for (const trip of bucket) ordered.push(trip);
  }
  return ordered.concat(unresolved);
}
