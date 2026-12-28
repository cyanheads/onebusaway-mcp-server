---
name: onebusaway-guide
description: Resolve and interpret onebusaway_* transit results when choosing a boarding stop, tracking a route or trip, checking disruptions, or reading service-day schedules. Use for multi-step questions where direction, agency, missing telemetry, or scheduled versus predicted times change the answer.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.4"
---

## Scope

Use OneBusAway for service at known stops, route timetables, and available real-time telemetry. For an origin-to-destination journey, obtain a routing plan elsewhere before using these tools to check its stops and departures. Coverage belongs to the configured instance; a failed lookup does not establish that transit service is absent in a city.

## Identifiers

| Identifier | Obtain from |
|:-----------|:------------|
| Agency | `onebusaway_list_agencies` or a discovered route; for vehicle lookup, use the namespace prefix of a known `vehicleId` |
| Stop | `onebusaway_search_stops` for names, or `onebusaway_find_stops` for location and an optional stop code; trip stop sequences also carry stop IDs |
| Route | `onebusaway_find_routes`, `onebusaway_list_routes_for_agency`, a stop's `routeIds`, or an arrival |
| Trip | An arrival, vehicle or scheduled stop time |
| Situation | Arrival or trip references, a notice naming an unresolved alert, or a feed ID where the instance shares IDs with REST |
| Block | A non-null block ID from `onebusaway_get_trip` |

Pass raw IDs from the same configured instance as tool arguments. Resource URIs accept URI encoding for their ID segment. Carry a non-null `serviceDateMs` from the same arrival or vehicle row as `tripId` into `onebusaway_get_trip`. A calendar date inferred from a prediction can select the wrong run after midnight.

## Gates

- Before choosing a boarding stop, reconcile its location, travel direction, served route and headsign with the rider’s destination. Opposite directions can have similar stop names. Check `distanceMeters` on code searches. OneBusAway can return a distant match, and the corners of the search square extend beyond `radius`. Resolve any ambiguity before giving boarding advice.
- Before tracking a numbered route, resolve its exact route ID and the vehicle agency namespace. A route can be operated by a different agency from the one in its vehicles' IDs.
- Before declaring a route or stop absent, check `outOfRange` and the instance’s coverage. Try coordinates near the service area or filter the agency’s route inventory by a name fragment or number. A name search can miss a known route. Agency inventory search tolerates spacing, accent and dash variants. Keep separators in names such as `Sea-Tac`.
- Follow `nextOffset` with the same filters, even when `limitExceeded` is false. Agency and vehicle paging cannot recover rows omitted upstream. If a name search overflows without returning rows, follow its notice. Repeating the same request cannot advance the page. Nearby searches may return a different sample each time.
- For delay at the stop, compare `predictedArrivalTime` with `scheduledArrivalTime`. `scheduleDeviation` describes the vehicle’s current timing. Null means unknown. `stopsAway` is a signed block stop sequence offset. Zero can also mean unavailable.
- Before interpreting an empty arrivals response as no service, check the applied window and then the dated stop schedule. If a notice reports a reduced radius, count, or window, use the applied value when describing coverage. An empty vehicle response may reflect missing real-time telemetry.
- Before concluding there are no disruptions, check unresolved references and the agency feed. An arrival window can miss alerts for other trips even when it includes some arrivals.
- Before presenting a local clock time, establish the agency timezone. Arrival and stop-schedule timestamps are epoch milliseconds; trip stop-sequence times are GTFS seconds from midnight. Keep extended service-day hours attached to their service day rather than silently wrapping them into the same day's early morning.
- Before using a block as a particular day's operating schedule, establish which service-calendar conditions apply. A block groups trips; its first returned configuration alone does not establish today's service.

## Workflows

For the next departure, match the route and headsign in `onebusaway_get_arrivals` or use `onebusaway_get_stop_context` for alert details too. Check the arrival’s own `status` before offering a ride. Exclude cancellations and trips ending here (`departureEnabled: false`), even if they show a scheduled time. The flags mark trip boundaries and cannot establish boarding permissions. Subtract `currentTime` from `predictedDepartureTime` for a countdown. If only `scheduledDepartureTime` is available, label it scheduled.

For a particular bus’s progress, check `status.activeTripId` in `onebusaway_get_trip` before attributing the vehicle’s status or cancellation. Another trip may be active on the same block. The top-level route, service date and schedule describe the requested trip. When a trip visits the same stop twice, match the arrival’s zero-based `stopSequence` to its `schedule` array. This index is distinct from GTFS `stop_sequence` and the block sequence. For route changes, follow the block ID and compare routes and headsigns within each applicable configuration. A missing route ID leaves the change unresolved. Use `includeStopTimes: false` on the block to compare endpoints across configurations. Cumulative slack cannot tell you how long a coach waits between two particular trips.

For a route overview, use `onebusaway_get_route` with `includeStops: true`. A group describes a route pattern. Only use its sequence as travel order when `ordered` is true. Check the specific trip for exceptions.

For the first trip toward a destination, pass the matching `directionId` and `limit: 1` to `onebusaway_get_schedule_for_route`, then confirm the headsign and departure time. The first direction listed can start later than another direction. For an intermediate stop or a completed trip, supply the route ID, service date, exact trip ID and `includeStopTimes: true`. A time window can match an intermediate stop even when both endpoints fall outside it. A null stop count or time means unknown. Check the notice for uncertain matches.

For route-wide locations, pass the route ID and vehicle agency namespace to `onebusaway_get_vehicles`. Add `onTripOnly: true` to focus on rows with trip IDs or `vehicleId` to follow one coach. Compare the dated reports with `currentTime` before describing a position as current. A trip ID alone cannot establish passenger service. Each page reads a fresh snapshot. Vehicles may repeat or disappear. Check omission counts and upstream truncation. A prediction can accompany an estimated position. Use `lastLocationUpdateTime` to judge the age of a location report and `lastKnownLocation` on arrivals or trip status for the reported position. `lastUpdateTime` can reflect other updates.

For tomorrow or another service day, choose the date in the agency’s timezone. The stop timetable includes trips ending there. Check the route timetable’s `lastStop` before calling a stop time a departure. Keep the service day explicit when hours extend past midnight. Use arrivals to check for a live prediction. For `service_date_out_of_range`, try a date nearer today. A `trip_not_found` on a dated lookup can also mean the service date and trip ID do not belong together. If you retry without `serviceDateMs`, check the returned date before assuming it covers the requested day.

For disruptions, reuse full alerts from stop context. Fetch `onebusaway_get_alert` for an unresolved situation ID or a single alert. Match each affected route and its `directionId` together, including direction `"0"`. Keep unresolved references visible in the answer.

For alerts beyond that window, call `onebusaway_list_alerts` on the stop agency’s feed where supported. The route can belong to another agency. For example, `1_68001` can pair with `40_102734` in feed `1`. Keep route and stop on the same `affects` entry. Check the unfiltered feed and other relevant agencies for broader disruptions. A notice displayed today can describe a future impact. Check the windows against the rider’s travel time. If a feed ID fails in `onebusaway_get_alert`, keep the feed information and explain that REST details are unavailable.
