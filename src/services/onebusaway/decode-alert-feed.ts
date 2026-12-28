/**
 * @fileoverview GTFS Realtime alert fields used by the agency export.
 * @module services/onebusaway/decode-alert-feed
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import protobuf from 'protobufjs';

/**
 * Wire projection of google/transit gtfs-realtime/proto/gtfs-realtime.proto.
 * Keep proto2 presence. A missing timestamp or direction is distinct from zero.
 */
const feed = protobuf
  .parse(`
  syntax = "proto2";
  message FeedMessage { required FeedHeader header = 1; repeated FeedEntity entity = 2; }
  message FeedHeader {
    required string gtfs_realtime_version = 1;
    optional uint32 incrementality = 2;
    optional uint64 timestamp = 3;
  }
  message FeedEntity { required string id = 1; optional Alert alert = 5; }
  message Alert {
    repeated TimeRange active_period = 1;
    repeated TimeRange communication_period = 2;
    repeated TimeRange impact_period = 3;
    repeated EntitySelector informed_entity = 5;
    optional TranslatedString url = 8;
    optional TranslatedString header_text = 10;
  }
  message TimeRange { optional uint64 start = 1; optional uint64 end = 2; }
  message EntitySelector {
    optional string agency_id = 1;
    optional string route_id = 2;
    optional int32 route_type = 3;
    optional TripDescriptor trip = 4;
    optional string stop_id = 5;
    optional uint32 direction_id = 6;
  }
  message TripDescriptor {
    optional string trip_id = 1;
    optional string route_id = 5;
    optional uint32 direction_id = 6;
  }
  message TranslatedString { repeated Translation translation = 1; }
  message Translation { required string text = 1; optional string language = 2; }
`)
  .root.lookupType('FeedMessage');

const epoch = z
  .number()
  .transform((seconds) => seconds * 1000)
  .pipe(z.int().nonnegative());
const periods = z.array(
  z.object({ start: epoch.optional(), end: epoch.optional() }).transform(({ start, end }) => ({
    ...(start !== undefined && { from: start }),
    ...(end !== undefined && { to: end }),
  })),
);
const translation = z
  .object({ translation: z.array(z.object({ text: z.string(), language: z.string().optional() })) })
  .transform(({ translation: entries }) => {
    const english = entries.find(({ language }) => language?.toLowerCase().split('-')[0] === 'en');
    return (english ?? entries.find(({ language }) => !language) ?? entries[0])?.text;
  });
const routeFields = { routeId: z.string().optional(), directionId: z.number().optional() };
const selector = z.object({
  ...routeFields,
  agencyId: z.string().optional(),
  routeType: z.number().optional(),
  trip: z.object({ ...routeFields, tripId: z.string().optional() }).optional(),
  stopId: z.string().optional(),
});
const message = z.object({
  header: z.object({
    gtfsRealtimeVersion: z.string().min(1),
    incrementality: z.number().optional(),
    timestamp: epoch.optional(),
  }),
  entity: z.array(
    z.object({
      id: z.string().min(1),
      alert: z.object({
        activePeriod: periods,
        communicationPeriod: periods,
        impactPeriod: periods,
        informedEntity: z.array(selector),
        url: translation.optional(),
        headerText: translation.optional(),
      }),
    }),
  ),
});

/** OneBusAway strips route prefixes by selector agency but stops by feed agency. */
function affectedEntity(entity: z.output<typeof selector>, feedAgency: string) {
  const { agencyId, routeType, trip, stopId } = entity;
  const routeId = entity.routeId ?? trip?.routeId;
  const directionId = entity.directionId ?? trip?.directionId;
  return {
    ...(agencyId && { agencyId }),
    ...(routeType !== undefined && { routeType }),
    ...(routeId && { localRouteId: routeId }),
    ...(agencyId && routeId && { routeId: `${agencyId}_${routeId}` }),
    ...(directionId !== undefined && { directionId }),
    ...(trip?.tripId && { tripId: trip.tripId }),
    ...(stopId && { localStopId: stopId, stopId: `${feedAgency}_${stopId}` }),
  };
}

/** Display-only periods say nothing about service impact. */
function activity(alert: z.output<typeof message>['entity'][number]['alert'], time: number | null) {
  if (!alert.impactPeriod.length && alert.communicationPeriod.length) return null;
  const windows = alert.impactPeriod.length ? alert.impactPeriod : alert.activePeriod;
  if (!windows.length) return true;
  if (time === null) {
    return windows.some(({ from, to }) => from === undefined && to === undefined) ? true : null;
  }
  return windows.some(
    ({ from, to }) => (from === undefined || time >= from) && (to === undefined || time < to),
  );
}

/** Decode one full snapshot. Never present a broken or incremental feed as an empty agency. */
export function decodeAlertFeed(bytes: Uint8Array, agencyId: string) {
  let snapshot: z.output<typeof message>;
  try {
    snapshot = message.parse(feed.toObject(feed.decode(bytes), { longs: Number, arrays: true }));
  } catch {
    throw serviceUnavailable('OneBusAway returned a malformed GTFS Realtime alert feed.', {
      reason: 'alert_feed_malformed',
    });
  }
  if (snapshot.header.incrementality) {
    throw serviceUnavailable('The alert export is not a full snapshot.', {
      reason: 'alert_feed_unsupported',
    });
  }
  const currentTime = snapshot.header.timestamp ?? null;
  return {
    currentTime,
    timezone: 'UTC',
    alerts: snapshot.entity.map(({ id, alert }) => ({
      id,
      summary: alert.headerText ?? null,
      url: alert.url ?? null,
      active: activity(alert, currentTime),
      activeWindows: alert.activePeriod,
      communicationWindows: alert.communicationPeriod,
      impactWindows: alert.impactPeriod,
      affects: alert.informedEntity.map((entity) => affectedEntity(entity, agencyId)),
    })),
  };
}
