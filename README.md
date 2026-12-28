<div align="center">
  <h1>@cyanheads/onebusaway-mcp-server</h1>
  <p><b>Query stops, routes, real-time arrivals, vehicle positions, and schedules from OneBusAway transit APIs via MCP. STDIO or Streamable HTTP.</b>
  <div>17 Tools • 2 Resources</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.7.0-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/onebusaway-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.6.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/onebusaway-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/onebusaway-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun->=1.5.0-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/onebusaway-mcp-server/releases/latest/download/onebusaway-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22onebusaway-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fonebusaway-mcp-server%22%5D%2C%22env%22%3A%7B%22ONEBUSAWAY_API_KEY%22%3A%22TEST%22%7D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://onebusaway.caseyjhand.com/mcp](https://onebusaway.caseyjhand.com/mcp)

</div>

---

## Overview

Find stops and routes, check arrivals and vehicle reports, and read schedules and service alerts. The default instance covers Puget Sound, including King County Metro, Sound Transit, Pierce Transit and Community Transit. The alert list requires a OneBusAway instance with a GTFS Realtime alert export.

### Tools

| Tool | Description |
|:---|:---|
| `onebusaway_list_agencies` | List the transit agencies on the instance, with IDs, contact info, and coverage area |
| `onebusaway_find_stops` | Find stops near a lat/lon, optionally filtered by stop code |
| `onebusaway_search_stops` | Resolve a stop name to a stop ID |
| `onebusaway_get_stop` | Fetch one stop by ID |
| `onebusaway_find_routes` | Find routes near a lat/lon, optionally filtered by name or number |
| `onebusaway_search_routes` | Resolve a route name or number to a route ID |
| `onebusaway_get_route` | Fetch route details and optional stop groups by destination |
| `onebusaway_list_routes_for_agency` | Filter and page an agency’s routes |
| `onebusaway_get_arrivals` | Real-time arrivals and departures at a stop, with schedule deviation, vehicle positions, and alerts attached to the stop or returned arrivals |
| `onebusaway_get_stop_context` | Stop details, real-time arrivals and available alert details from one upstream request |
| `onebusaway_list_alerts` | Browse an agency’s GTFS Realtime alert feed by route or stop |
| `onebusaway_get_alert` | Full service alert detail by situation ID |
| `onebusaway_get_trip` | Trip route, service date, stop sequence and the vehicle's current status |
| `onebusaway_get_block` | Ordered trips, routes and named stop times for each service-calendar configuration |
| `onebusaway_get_vehicles` | Page vehicle reports by agency, route, vehicle ID or presence of a trip ID |
| `onebusaway_get_schedule_for_stop` | Scheduled stop times by route and direction, including trips ending here |
| `onebusaway_get_schedule_for_route` | Daily trip summaries by direction, with full stop times on request |

### Resources

| Resource | Description |
|:---|:---|
| `onebusaway://stop/{stopId}` | Stop metadata: name, coordinates, served routes, wheelchair accessibility |
| `onebusaway://route/{routeId}` | Route metadata: short name, description, agency, schedule URL |

The same data is available to tool-only clients through `onebusaway_get_stop` and `onebusaway_get_route`.

## Capability reference

**Paging.** Pass `nextOffset` as `offset` with the same filters. `count` covers the page. Agency route, vehicle, alert and paged timetable responses give `total` across matches. A true `limitExceeded` on an agency route or vehicle list warns of upstream omissions that local paging cannot recover.

The two geographic searches ignore a blank `query`. The two name searches require a nonempty string and reject whitespace alone with `blank_query` before contacting OneBusAway.

Name searches fetch the first `offset + maxCount` suggestions, so deeper pages cost more. The sum uses the applied page size and must fit a signed 32-bit integer. Repeated IDs count. Filtering can leave an empty page with `limitExceeded: true`. Follow the notice to raise `maxCount` or refine the query. Results can shift between requests. A 404 or empty list returns a successful miss. A missing body without a miss signal yields a service error.

### `onebusaway_list_agencies` <sub>tool</sub>

- No input; returns agencies with IDs, contact info, timezones, coverage centers, and full coverage widths in degrees
- `limitExceeded` flags an upstream-capped list, with no pagination to fetch the rest

---

### `onebusaway_find_stops` <sub>tool</sub>

- Supply `lat` and `lon`. `radius` is half the side of the square (default 300 m, cap 1600 m). `distanceMeters` gives each stop’s distance from the center, rounded to the nearest meter
- `query` matches the stop code on the sign. OneBusAway considers up to ten code candidates and can return the closest one outside the square. Check the notice and distance before choosing it
- Each stop carries `id`, `code`, `direction`, `wheelchairBoarding` (`ACCESSIBLE` / `NOT_ACCESSIBLE` / `UNKNOWN`), all `routeIds`, and `routes` with `id`, `shortName`, and `agencyId` where the response includes a matching reference
- `maxCount` defaults to 100 and caps at 250. With `limitExceeded: true`, the sample can change on repeat calls. Raise `maxCount` or split the area at the cap. If `outOfRange` is true, check `onebusaway_list_agencies` for coverage. An absent flag leaves coverage unknown

---

### `onebusaway_search_stops` <sub>tool</sub>

- `query` (stop name fragment) required; `maxCount` defaults to 10 and caps at 3500. For a code from a stop sign, use `onebusaway_find_stops` with the stop's approximate location and code as `query`
- Use `offset` and `nextOffset` to page matches. Each row has the `onebusaway_get_stop` fields. Only geographic searches return `distanceMeters`

---

### `onebusaway_get_stop` <sub>tool</sub>

- Supply `stopId` for stop metadata, coordinates, accessibility, route IDs and available route summaries
- Unknown IDs fail as `stop_not_found`, with recovery via `onebusaway_find_stops` or `onebusaway_search_stops`

---

### `onebusaway_find_routes` <sub>tool</sub>

- Supply `lat` and `lon`. `radius` is half the side of the square (default 500 m, cap 1600 m). Supply both `latSpan` and `lonSpan` for a box. A single span is ignored with a notice giving the applied radius. `query` filters by route name or number
- Each route carries `shortName`, `longName`, `agencyId`, GTFS `type` (0=tram … 5=cable_car), `color` and schedule `url`
- `maxCount` defaults to 10 and caps at 50. As with nearby stops, `limitExceeded` flags a sample with no stable continuation. `outOfRange: true` calls for checking instance coverage

---

### `onebusaway_search_routes` <sub>tool</sub>

- Supply `query` (route name or number). `maxCount` defaults to 10 and caps at 6000 per page. Continue with `nextOffset` as `offset`
- Returns `shortName`, `longName`, `agencyId`, and GTFS `type`. `limitExceeded` means OneBusAway reported more matching routes than it returned
- Search can return an empty list for a known route. Use `onebusaway_find_routes` near the service area or `onebusaway_list_routes_for_agency` to check the agency's routes

---

### `onebusaway_get_route` <sub>tool</sub>

- Supply `routeId` for `shortName`, `longName`, `description`, agency, GTFS `type`, `color`, and schedule `url`
- Set `includeStops: true` for a second request. Each `stopGroupings` entry has a type, an `ordered` flag and `stopGroups` with IDs, destination names and stop details. Only direction groups have a `directionId`. Keep repeated visits. Infer travel order only when `ordered` is true. Use `onebusaway_get_trip` for an individual itinerary
- `ungroupedStops` retains stops outside every group. Missing references keep the ID with null details and a notice. If the stop request fails, the expanded call fails
- Unknown IDs fail as `route_not_found`, with recovery via `onebusaway_find_routes` or `onebusaway_list_routes_for_agency`

---

### `onebusaway_list_routes_for_agency` <sub>tool</sub>

- `agencyId` required; unknown agencies fail as `agency_not_found`
- Optional `query` matches a case-insensitive substring of the short name, long name or description. It also matches spacing, dash, accent and quote variants. `Bellevue – Seattle` matches `Bellevue - Seattle`, while `seatac` alone misses `Sea-Tac`. Omit `query` or pass `""` for all routes. Whitespace alone fails with `blank_query`
- Matches are ordered by route ID. `limit` defaults to 500 and caps at 4000. Each row includes `shortName`, `longName`, `description`, GTFS `type`, `color` and `url`

---

### `onebusaway_get_arrivals` <sub>tool</sub>

- `stopId` is required. The window uses nonnegative integers for `minutesBefore` (default 5, cap 60) and `minutesAfter` (default 35, cap 240). For later departures, use `onebusaway_get_schedule_for_stop`
- Check `status` for cancellation. `arrivalEnabled: false` marks a trip start and `departureEnabled: false` a trip end. These flags describe trip boundaries. Boarding rules require separate evidence
- Use `predictedDepartureTime` when available, otherwise `scheduledDepartureTime` for a scheduled departure. A terminating trip can still have a scheduled time. Missing flags and unavailable departure predictions are null
- Compare `predictedArrivalTime` with `scheduledArrivalTime` for delay at the stop. `scheduleDeviation` describes the vehicle, which can be on another trip in its block. It is null without a predicted vehicle status and a supplied deviation
- Pass `tripId` and any non-null `serviceDateMs` to `onebusaway_get_trip`. A non-null `stopSequence` indexes the visit in that trip’s schedule, starting at zero
- `stopsAway` is the queried stop's block sequence minus the vehicle's next stop block sequence. Zero can also mean unavailable
- `situations[]` contains each resolved stop or arrival alert once. `notice` lists unresolved IDs for `onebusaway_get_alert`. Each arrival retains its own `situationIds`. Alerts attached only to other arrivals can be missing even with a nonempty window

---

### `onebusaway_get_stop_context` <sub>tool</sub>

- Same input as `onebusaway_get_arrivals`, and the same `stop_not_found` / `rate_limited` failures; one call issues one upstream request
- Returns `stop` (the `onebusaway_get_stop` fields without `routeIds` and `routes`), `arrivals` in the `onebusaway_get_arrivals` shape, and `alerts` in the `onebusaway_get_alert` shape, including stop-wide alerts
- When the upstream response omits the stop, `stop` is null; a referenced alert missing from the response is left out; either way a `notice` names the tool to fetch it with
- Both arrival tools draw from the stop and the arrivals in the requested window. Check `onebusaway_list_alerts` for disruptions outside that window

---

### `onebusaway_list_alerts` <sub>tool</sub>

- Supply `agencyId` to read one GTFS Realtime alert feed in alert ID order. `limit` defaults to 100 and caps at 500. Use `nextOffset` for another page. An empty feed can also mean an unknown agency
- Optional `routeId` and `stopId` must occur together on one affected entity when both are supplied. For example, `{"agencyId":"1","routeId":"40_102734","stopId":"1_68001"}` uses the selector agency for the route and the feed agency for the stop. Remove filters to check broader alerts. Other feeds and ID conventions can affect coverage
- Each alert includes its ID, available summary and URL, affected entities and windows in Unix milliseconds. End times are exclusive. Future alerts remain visible. `active` uses impact periods or legacy active periods at the feed’s `currentTime`. Display periods alone leave impact unknown. The feed provides no timezone, so the tool uses UTC
- Feed IDs work as `situationId` only on instances that share IDs with REST. If the export is unavailable, try `onebusaway_get_stop_context` for alerts in the arrival window

---

### `onebusaway_get_alert` <sub>tool</sub>

- Pass a `situationId` from an unresolved alert notice, `situations[].id` or `arrivals[].situationIds`. Unknown IDs fail as `situation_not_found`
- Returns a TPEG `reason` code, `severity`, `consequenceMessage`, `affects` (agency, route, direction, stop or trip scope), `consequences` with diversion stop IDs, and `activeWindows`. Keep `affects[].directionId` with the route it qualifies, including `"0"`

---

### `onebusaway_get_trip` <sub>tool</sub>

- Supply `tripId`. Pass the same row’s `serviceDateMs` from arrivals or vehicles when available, including for service after midnight. `includeSchedule` (default true) adds the stop sequence with GTFS times and `distanceAlongTripMeters`
- The top-level `tripId`, `routeId`, `serviceDateMs` and `schedule` describe the requested trip. The route ID and service date come from the response and are null when unavailable, even if you supplied a date
- `status.activeTripId` identifies the trip the live status describes, which may be a different trip in the same block. Attribute `status.status` (including cancellation) only to that active trip. `status.blockTripSequence` gives its sequence when available. Pass a non-null `blockId` to `onebusaway_get_block`
- `status.lastUpdateTime` and `status.scheduleDeviation` are null when unavailable. A reported deviation of zero with a prediction means on time
- Compare dated vehicle updates with the response’s `currentTime` in Unix milliseconds. For a dated `trip_not_found`, check both the trip ID and its `serviceDateMs`, or omit the date and check the `serviceDateMs` OneBusAway returns
- If a completed trip returns `trip_not_found`, call `onebusaway_get_schedule_for_route` with its `routeId`, `date`, `tripId` and `includeStopTimes: true`

---

### `onebusaway_get_block` <sub>tool</sub>

- Single `blockId`, from `onebusaway_get_trip`; unknown IDs fail as `block_not_found`
- Top-level `trips`, `activeServiceIds`, and `inactiveServiceIds` describe the first returned configuration; `alternateConfigurations` preserves every remaining configuration in order. Service IDs are calendar conditions, not a claim that a configuration operates today
- Each trip carries `distanceAlongBlock`, `accumulatedSlackTime` (cumulative slack in seconds), and `blockStopTimes` by default. Optional exact `tripId` or `departureFromSec` / `departureBeforeSec` selects complete trips independently in every configuration, retaining empty configuration slots
- Use `includeStopTimes: false` for `stopCount`, `firstStop` and `lastStop` in place of each full sequence. Selection still checks intermediate departures
- Each trip's `routeId`, `routeShortName` and `tripHeadsign`, and each stop's `stopName`, come from the same response. Missing values are null. The original trip and stop IDs are always retained
- With selectors, `selection.total` / `returned` count trip occurrences across configurations; `configurationCounts[0]` describes the top-level configuration, then one entry per alternative

Example: `{"blockId":"<blockId from onebusaway_get_trip>","departureFromSec":86400,"departureBeforeSec":90000}` selects trips with any departure from 24:00 inclusive to 25:00 exclusive, retaining their complete stop sequences.

---

### `onebusaway_get_vehicles` <sub>tool</sub>

- `agencyId` is the vehicle ID's agency namespace. Use the prefix of a known `vehicleId` from an arrival or trip. A route's operating agency can differ. The optional `routeId` filters that namespace's results by exact route ID
- Combine `vehicleId` (exact match) and `onTripOnly: true` with the route filter before paging. Blank IDs omit those filters. A trip ID alone cannot establish passenger service. Compare `currentTime` with the dated report times and check the count of tripless matches
- A missing match can reflect a different agency prefix, missing telemetry or upstream truncation. Check `onebusaway_list_agencies` and the full route ID in `onebusaway_list_routes_for_agency`
- Matches are ordered by vehicle ID. `limit` defaults to 100 and caps at 2500. Each page uses a fresh snapshot, so vehicles can repeat or disappear between pages
- Each row includes the provider’s `status` when available, `position`, `orientation`, `phase`, `scheduleDeviation`, `tripId`, `nextStop` and `predicted`. `lastUpdateTime` covers any update. `lastLocationUpdateTime` covers only location reports
- `tripId` prefers the active trip and otherwise uses the vehicle’s trip ID. `serviceDateMs` is available only from the active trip. Route and headsign metadata resolve from the selected ID. `orientation` measures counter-clockwise degrees from east (0=east, 90=north, 180=west, 270=south)
- Records missing latitude or longitude are skipped: `omittedWithoutPosition` counts them across the agency, and `omittedWithoutPositionOnRoute` counts resolved matches when filtering by route. These counts are independent of upstream truncation

---

### `onebusaway_get_schedule_for_stop` <sub>tool</sub>

- `stopId` required; optional `date` as a real `YYYY-MM-DD` calendar date, default (omitted or blank) today in the agency's timezone; unknown stops fail as `stop_not_found`
- When the stop agency reference is absent, the timetable uses a common valid timezone only if every scheduled route resolves to that zone. Otherwise it uses UTC. A dated empty timetable can reflect limited coverage
- `departures` groups scheduled stop times by route and direction, each with `scheduledDepartureTime` and `tripId`. Trips can end here. Check `lastStop` in `onebusaway_get_schedule_for_route`
- `serviceDateMs` preserves the upstream schedule-date marker: query time for an omitted/blank date, instance-local midnight for an explicit date; it is not rounded to a service-day boundary
- Optional `routeId`, `departureFromMs` and `departureBeforeMs` combine with AND. Time bounds are non-negative integer Unix milliseconds, lower inclusive and upper exclusive. Selected results omit empty directions and routes. `selection.total` and `selection.returned` count stop times before and after filtering
- Static schedule only; live predictions come from `onebusaway_get_arrivals`

`{"stopId":"1_75403","routeId":"1_100259","departureFromMs":1792882800000,"departureBeforeMs":1792886400000}` selects that route’s stop times in the given epoch interval.

---

### `onebusaway_get_schedule_for_route` <sub>tool</sub>

- `routeId` required; optional `date` as a real `YYYY-MM-DD` calendar date, default (omitted or blank) today; unknown routes fail as `route_not_found`
- `service_date_out_of_range` means the instance explicitly reported a date outside its timetable. Try a date nearer today
- Supply `directionId` to select one direction, optionally with a trip ID or departure bounds. Omit it or leave it blank for all directions. Request `limit` or `offset` to page the selection (defaults within paging mode are 100 and 0). `tripCount` and `selection.returned` count matches before paging
- Both modes include `tripId`, `tripHeadsign`, `serviceId` and `directionId`. The grouping supplies the direction, then the trip reference, otherwise null. Directions appear in first-seen order, with trips sorted by first departure within each direction. Untimed trips follow timed trips. Trips without a known direction come last in source order
- Each summary gives `stopCount`, `firstStop` (with departure time) and `lastStop` (with arrival time). Both endpoints include the stop ID and name. Empty sequences have count zero, missing sequences have count null, and both have null endpoints
- Set `includeStopTimes: true` to restore the full `stops` array in place of the summary. Add an exact `tripId` for just one sequence. A notice identifies trips whose stop times were unavailable
- Missing arrival or departure times remain null. A departure window returns confirmed matches and names trips with an uncertain match in a notice
- `serviceDateMs` preserves the upstream route `scheduleDate`, identifying the schedule's service day
- Route, stop, headsign, and service metadata resolve from references first, retaining legacy metadata and grouping fallbacks where reference fields are absent or empty
- Select by exact `tripId` or by `departureFromSec` (inclusive) and `departureBeforeSec` (exclusive). Bounds are non-negative integer GTFS seconds from midnight, including values beyond 86400. A departure at any stop can match, and the summary still shows the original endpoints. `selection.total` and `selection.returned` count trips before and after filtering
- Static schedule only; live predictions come from `onebusaway_get_arrivals` at a stop

Example: `{"routeId":"1_100259","departureFromSec":28800,"departureBeforeSec":32400}` selects trips with any departure from 08:00 inclusive to 09:00 exclusive.

For route and block schedules, a nonblank `tripId` cannot be combined with departure bounds. Blank optional IDs mean omitted; either bound may be omitted, and two supplied bounds must increase. Without selectors or paging, all three tools return their complete mapped response with no selection metadata or default cap. Selection counts describe only that upstream response, not omitted upstream service; a zero match is a successful result with a notice.

Arrivals, stop context, trips, vehicles, schedules, and alerts include a validated IANA `timezone`; epoch clocks and date headings carry that zone explicitly. Arrivals use the stop’s agency, vehicles the requested agency, and trips and route timetables the referenced route’s agency. Each REST alert resolves its own agency, route, trip, and stop scopes and uses their zone only when every scope resolves and agrees. Missing, invalid, unresolved, or conflicting zones use `UTC`, without additional requests. Epoch numbers and GTFS seconds remain unchanged, including schedule times beyond `24:00`.

---

### `onebusaway://stop/{stopId}` <sub>resource</sub>

- Stop record as `application/json`, the same shape `onebusaway_get_stop` returns
- `stopId` comes from `onebusaway_find_stops` or `onebusaway_search_stops`

---

### `onebusaway://route/{routeId}` <sub>resource</sub>

- Route record as `application/json`, the same shape `onebusaway_get_route` returns
- `routeId` comes from `onebusaway_find_routes` or `onebusaway_list_routes_for_agency`

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

OneBusAway-specific:

- Wraps [`onebusaway-sdk`](https://www.npmjs.com/package/onebusaway-sdk) with typed error classification (`NotFound`, `RateLimited`, `ValidationError` for an upstream 400, `ServiceUnavailable`)
- Defaults to the Puget Sound instance (`api.pugetsound.onebusaway.org`), where `ONEBUSAWAY_API_KEY=TEST` works for development; `ONEBUSAWAY_BASE_URL` points it at any other OneBusAway instance
- Stop and route IDs are agency-prefixed, `{agencyId}_{localId}` (stop `1_75403`, route `1_100259`). Pass raw IDs from the configured instance as tool arguments. Resource URIs accept URI encoding for their ID segment
- One shared pacer queues requests against the API key’s budget. On `rate_limited`, wait `data.retryAfter` seconds. The delay reflects the current upstream cooldown or the projected wait for a queue slot
- Overlapping reads of the same agency, route, stop, search, block or timetable share one queued or running request. Each caller applies its own selectors. Completed results are never cached. Arrivals, stop context, trip status, vehicles and alerts always make independent requests
- Transit data only, no trip planning; server-level instructions walk agents through the ID format and the common lookup chains

Agent-friendly output:

- `predicted` means a real-time prediction is available. Positions can be estimates. Check `lastLocationUpdateTime` for a location report and `lastKnownLocation` on arrivals and trip status for reported coordinates. Null means unknown
- Text results preserve provider text and line breaks in Markdown. Web URLs render as links
- Machine-readable times: `scheduleDeviation` in seconds; arrival, stop-schedule, and update timestamps in Unix milliseconds; trip, route-schedule, and block stop times in GTFS seconds from midnight
- Chainable IDs: `stopId` from the stop tools feeds arrivals, `tripId` feeds `onebusaway_get_trip`, `blockId` feeds `onebusaway_get_block`, `situationIds` feed `onebusaway_get_alert`, and `agencyId` feeds vehicles and route listing
- Typed error contracts whose recovery hints name the next tool to call, plus a `notice` on empty or truncated results

## Getting started

### Public Hosted Instance

A public instance is available at `https://onebusaway.caseyjhand.com/mcp` — no installation required. Point any MCP client at it via Streamable HTTP:

```json
{
  "mcpServers": {
    "onebusaway-mcp-server": {
      "type": "streamable-http",
      "url": "https://onebusaway.caseyjhand.com/mcp"
    }
  }
}
```

### Self-Hosted / Local

Add the following to your MCP client configuration file. `ONEBUSAWAY_API_KEY=TEST` works on the Puget Sound instance without registration.

```json
{
  "mcpServers": {
    "onebusaway-mcp-server": {
      "type": "stdio",
      "command": "bunx",
      "args": ["@cyanheads/onebusaway-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info",
        "ONEBUSAWAY_API_KEY": "TEST"
      }
    }
  }
}
```

Or with npx (no Bun required):

```json
{
  "mcpServers": {
    "onebusaway-mcp-server": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@cyanheads/onebusaway-mcp-server@latest"],
      "env": {
        "MCP_TRANSPORT_TYPE": "stdio",
        "MCP_LOG_LEVEL": "info",
        "ONEBUSAWAY_API_KEY": "TEST"
      }
    }
  }
}
```

Or with Docker:

```json
{
  "mcpServers": {
    "onebusaway-mcp-server": {
      "type": "stdio",
      "command": "docker",
      "args": [
        "run", "-i", "--rm",
        "-e", "MCP_TRANSPORT_TYPE=stdio",
        "-e", "ONEBUSAWAY_API_KEY=TEST",
        "ghcr.io/cyanheads/onebusaway-mcp-server:latest"
      ]
    }
  }
}
```

For Streamable HTTP, set the transport and start the server:

```sh
MCP_TRANSPORT_TYPE=http MCP_HTTP_PORT=3010 ONEBUSAWAY_API_KEY=TEST bun run start:http
# Server listens at http://localhost:3010/mcp
```

### Prerequisites

- [Bun v1.5.0](https://bun.sh/) or higher (or Node.js v24+).
- A OneBusAway API key. `TEST` works on the Puget Sound instance for development; for production use or other instances, register at the relevant agency's developer portal.

### Installation

1. **Clone the repository:**

```sh
git clone https://github.com/cyanheads/onebusaway-mcp-server.git
```

2. **Navigate into the directory:**

```sh
cd onebusaway-mcp-server
```

3. **Install dependencies:**

```sh
bun install
```

4. **Configure environment:**

```sh
cp .env.example .env
# edit .env — set ONEBUSAWAY_API_KEY if needed
```

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `ONEBUSAWAY_API_KEY` | OneBusAway API key. `TEST` works on the Puget Sound instance. | `TEST` |
| `ONEBUSAWAY_BASE_URL` | Base URL of the OneBusAway instance. | `https://api.pugetsound.onebusaway.org` |
| `ONEBUSAWAY_CLAMP_LIMITS` | Apply the documented caps to counts, page sizes, radii and arrival windows. Each reduction reports the requested and applied values. Set `false` to reject over-cap inputs. | `true` |
| `ONEBUSAWAY_RATE_LIMIT_REQUESTS` | Upstream requests allowed per window, shared by all callers. | `20` |
| `ONEBUSAWAY_RATE_LIMIT_WINDOW_MS` | Width of the sliding rate window, in ms. | `60000` |
| `ONEBUSAWAY_RATE_LIMIT_MAX_WAIT_MS` | Longest a call waits for a slot before failing as `rate_limited`, in ms. Keep it under the SDK's 60 s request timeout. | `45000` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `notice`, `warning`, `error`). Use this for diagnostics. The server disables raw OneBusAway SDK debug output to protect credentials. | `info` |
| `LOGS_DIR` | Directory for log files. Relative paths resolve inside the server package. Use an absolute path to write elsewhere. | `<server-package>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for the full list of optional overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

- **Build and run the production version:**

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests:**

  ```sh
  bun run devcheck       # Lint, format, typecheck, security, changelog sync
  bun run test           # Vitest test suite
  bun run test:coverage  # Test suite with coverage, held to the framework thresholds
  bun run lint:mcp       # Validate MCP definitions against spec
  ```

### Docker

```sh
docker build -t onebusaway-mcp-server .
docker run --rm -e ONEBUSAWAY_API_KEY=TEST -p 3010:3010 onebusaway-mcp-server
```

The Dockerfile defaults to HTTP transport, stateless session mode, and logs to `/var/log/onebusaway-mcp-server`. OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point: registers tools and resources, sets server instructions, inits the OneBusAway service. |
| `src/config` | Server-specific env var parsing and validation with Zod. |
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`) plus the schemas and format helpers they share. |
| `src/mcp-server/resources` | Stop and route resource definitions (`*.resource.ts`). |
| `src/services/onebusaway` | OneBusAway service: wraps `onebusaway-sdk`, paces upstream requests, classifies errors; domain types. |
| `tests/` | Vitest tests for the tools, resources, service, and config. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging, `ctx.state` for tenant-scoped storage
- Register new tools and resources in the `createApp()` arrays in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

Apache-2.0 — see [LICENSE](LICENSE) for details.

Transit data from the default [Puget Sound OneBusAway API](https://api.pugetsound.onebusaway.org), operated by Sound Transit and King County Metro, is governed by the [Sound Transit Transit Data Terms of Use](https://www.soundtransit.org/help-contacts/business-information/open-transit-data-otd/transit-data-terms-use), and users of the hosted endpoint receive it under those terms. Key obligations:

- **Clause 2**: usage metrics are available on request.
- **Clause 3**: data is fetched live from the OneBusAway API and is not modified or cached beyond the request cycle.
- **Clause 4**: you agree to pass substantially similar terms through to any users you provide this data to.
- **Clause 7**: this server does not use Sound Transit trademarks in its name or branding.
