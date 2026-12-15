# onebusaway-mcp-server — Design

## MCP Surface

### Tools

| Name | Description | Key Inputs | Annotations |
|:-----|:------------|:-----------|:------------|
| `onebusaway_get_arrivals` | Real-time arrivals and departures at a stop. Returns predicted and scheduled times, vehicle positions, schedule deviation, and any active service alerts. | `stopId`, `minutesBefore?` (0–60), `minutesAfter?` (0–240) | `readOnlyHint: true` |
| `onebusaway_get_stop_context` | Stop details, arrivals and full details for resolved service alerts from one request. | `stopId`, `minutesBefore?` (0–60), `minutesAfter?` (0–240) | `readOnlyHint: true` |
| `onebusaway_get_alert` | Full detail for one service alert (situation) by ID. | `situationId` | `readOnlyHint: true` |
| `onebusaway_get_block` | Ordered trips and calendar conditions for the first configuration and every alternative. | `blockId`, `tripId?` or `departureFromSec?` / `departureBeforeSec?` | `readOnlyHint: true` |
| `onebusaway_find_stops` | Find stops by location or code, including distance and coverage information. | `lat`, `lon`, `radius?`, `query?`, `maxCount?` | `readOnlyHint: true` |
| `onebusaway_find_routes` | Find transit routes near a location or search by name. Returns route IDs, short names, descriptions, and agency. | `lat`, `lon`, `radius?`, `latSpan?`, `lonSpan?`, `query?`, `maxCount?` | `readOnlyHint: true` |
| `onebusaway_get_stop` | Fetch details for a specific stop by ID. Returns name, coordinates, served routes, and wheelchair accessibility. | `stopId` | `readOnlyHint: true` |
| `onebusaway_get_route` | Fetch details for a specific route by ID, including schedule URL and route color. | `routeId` | `readOnlyHint: true` |
| `onebusaway_get_schedule_for_stop` | Scheduled stop times by route and direction, including terminating trips. | `stopId`, `date?` (`YYYY-MM-DD`), `routeId?`, `departureFromMs?`, `departureBeforeMs?` | `readOnlyHint: true` |
| `onebusaway_get_schedule_for_route` | Trip summaries by direction, optionally with full sequences. | `routeId`, `date?` (`YYYY-MM-DD`), `includeStopTimes?`, `tripId?` or `departureFromSec?` / `departureBeforeSec?` | `readOnlyHint: true` |
| `onebusaway_get_trip` | Requested route, service date and stop sequence alongside the vehicle's live status. | `tripId`, `serviceDateMs?`, `includeSchedule?` | `readOnlyHint: true` |
| `onebusaway_get_vehicles` | Page vehicle positions and status by vehicle agency, optionally filtered to one route. | `agencyId`, `routeId?`, `limit?`, `offset?` | `readOnlyHint: true` |
| `onebusaway_list_agencies` | List all transit agencies served by this OneBusAway instance, with agency IDs needed for other calls. | (none) | `readOnlyHint: true`, `openWorldHint: false` |
| `onebusaway_list_routes_for_agency` | Filter and page an agency’s routes. | `agencyId`, `query?`, `limit?`, `offset?` | `readOnlyHint: true`, `openWorldHint: false` |
| `onebusaway_search_stops` | Search for stops by name. | `query`, `maxCount?`, `offset?` | `readOnlyHint: true` |
| `onebusaway_search_routes` | Search for routes by name or number. Useful for resolving a route short name (e.g. "44") to a route ID. | `query`, `maxCount?`, `offset?` | `readOnlyHint: true` |

### Resources

| URI Template | Description | Pagination |
|:-------------|:------------|:-----------|
| `onebusaway://stop/{stopId}` | Stop metadata — name, coordinates, served routes, accessibility. | No |
| `onebusaway://route/{routeId}` | Route metadata — short name, description, agency, schedule URL. | No |

### Prompts

None. The domain is operational data queries — no recurring analysis framework or structured interaction template earns a prompt here.

---

## Overview

MCP server wrapping the [OneBusAway REST API](https://developer.onebusaway.org/api/where) — the open-source real-time transit data platform used by multiple US transit agencies. Primary instance is Puget Sound (King County Metro, Sound Transit, Pierce Transit, Community Transit, Kitsap Transit, Washington State Ferries, and others). Other instances include NYC MTA, Tampa, San Diego.

The server provides real-time arrivals, vehicle tracking, route/stop discovery, and schedule lookup. It is read-only — trip planning is out of scope (OneBusAway defers to OpenTripPlanner for routing).

**Target users:** agents helping riders ("when's the next bus?", "where is the 44 right now?", "what stops are near Pike Place Market?") and agents building transit-aware workflows (schedule analysis, delay monitoring, route research).

---

## Requirements

- Read-only access to transit data: agencies, routes, stops, arrivals, vehicles, schedules, trip status
- Multi-instance: configurable `ONEBUSAWAY_BASE_URL` (default: Puget Sound) and `ONEBUSAWAY_API_KEY` (default: `TEST`)
- Real-time predictions: arrivals return both scheduled and predicted times with schedule deviation in seconds
- Service alert passthrough: arrivals include IDs and resolved summaries, trip details include IDs, and stop context returns resolved alert details
- No trip planning — direct users to transitapp.com, Google Maps, or OpenTripPlanner
- Rate limits: pace requests against the configured key budget and report the shared cooldown after HTTP 429

---

## Services

| Service | Wraps | Used By |
|:--------|:------|:--------|
| `OneBusAwayService` | `onebusaway-sdk` npm client | All tools |

One service owns the SDK client, configured at startup with `baseURL`, `apiKey` and `maxRetries: 0`. A process-wide pacer (`ONEBUSAWAY_RATE_LIMIT_*`) queues requests against the shared API key's budget. Failure to get a slot returns retryable `rate_limited`.

Overlapping metadata, discovery, block and schedule reads share a pending request keyed by SDK operation, path and effective query. Sharing before pacing saves a slot while discarding settled results keeps each subsequent read live. Each caller maps and selects independently. Only the last queued cancellation withdraws a request. Dispatched reads finish normally. Arrivals, stop context, trip details, vehicles and alerts stay independent.

---

## Config

| Env Var | Required | Description |
|:--------|:---------|:------------|
| `ONEBUSAWAY_API_KEY` | No (defaults to `TEST`) | API key for the OneBusAway instance. `TEST` works on Puget Sound for development. |
| `ONEBUSAWAY_BASE_URL` | No (defaults to Puget Sound) | Base URL of the OneBusAway instance. Override to target NYC (`https://bustime.mta.info`), Tampa (`https://api.tampa.onebusaway.org`), or a self-hosted instance. |
| `ONEBUSAWAY_CLAMP_LIMITS` | No (defaults to `true`) | Clamp over-limit search counts, page sizes, radii and arrival windows. Set `false` to reject them before the upstream request. |
| `ONEBUSAWAY_RATE_LIMIT_REQUESTS` | No (defaults to `20`) | Upstream requests allowed per window, shared by all callers. |
| `ONEBUSAWAY_RATE_LIMIT_WINDOW_MS` | No (defaults to `60000`) | Width of the sliding rate window, in ms. |
| `ONEBUSAWAY_RATE_LIMIT_MAX_WAIT_MS` | No (defaults to `45000`) | Longest a call waits for a slot before failing as `rate_limited`, in ms. |

---

## Domain Mapping

| Noun | Operations | API Endpoint(s) |
|:-----|:-----------|:----------------|
| Agency | list, get | `agencies-with-coverage`, `agency/{id}` |
| Stop | find (by location), find (by code), get, list-for-agency, list-for-route, search | `stops-for-location`, `stop/{id}`, `stops-for-agency/{id}`, `stops-for-route/{id}`, `search/stop` |
| Route | find (by location), get, list-for-agency, search | `routes-for-location`, `route/{id}`, `routes-for-agency/{id}`, `search/route` |
| Arrival/Departure | list (for stop), get (single) | `arrivals-and-departures-for-stop/{id}`, `arrival-and-departure-for-stop/{id}` |
| Trip | get details, get for vehicle | `trip-details/{id}`, `trip-for-vehicle/{id}`, `trips-for-route/{id}` |
| Vehicle | list (for agency) | `vehicles-for-agency/{id}` |
| Schedule | get for stop, get for route | `schedule-for-stop/{id}`, `schedule-for-route/{id}` |

Not every operation becomes a tool. Operations used only for resolution (e.g., `stop-ids-for-agency`, `route-ids-for-agency`) are omitted — they're implementation details of the service layer, not agent-facing operations.

---

## Implementation Order

1. `OneBusAwayService` — SDK client init, all API calls, typed response shapes
2. Config (`server-config.ts`) — `ONEBUSAWAY_API_KEY`, `ONEBUSAWAY_BASE_URL`
3. Discovery tools: `onebusaway_list_agencies`, `onebusaway_find_stops`, `onebusaway_find_routes`
4. Search tools: `onebusaway_search_stops`, `onebusaway_search_routes`
5. Entity fetch tools: `onebusaway_get_stop`, `onebusaway_get_route`
6. Real-time tools: `onebusaway_get_arrivals`, `onebusaway_get_stop_context`, `onebusaway_get_alert`, `onebusaway_get_trip`, `onebusaway_get_block`, `onebusaway_get_vehicles`
7. Schedule tools: `onebusaway_get_schedule_for_stop`, `onebusaway_get_schedule_for_route`
8. Agency tools: `onebusaway_list_routes_for_agency`
9. Resources: `onebusaway://stop/{stopId}`, `onebusaway://route/{routeId}`

Each step is independently testable.

---

## Tool Specifications

### Shared response and error contracts

`structuredContent` carries typed values. `content[]` renders the same information, preserving literal provider text and line breaks in Markdown. HTTP(S) URL fields become links with their original destinations. Relative and non-web targets remain literal. Missing values appear explicitly in text.

The schemas below focus on domain fields. Collection counts describe delivered rows. Notices explain partial results and applied limits. A clamp reports both values, logs a warning and increments `onebusaway.input.clamped`. Strict mode advertises hard maxima and rejects over-limit inputs before dispatch.

- HTTP 400 returns a non-retryable `ValidationError` with safe field errors when available. Otherwise the caller gets generic correction advice. Responses and logs omit raw SDK messages, bodies, causes and credentials.
- HTTP 429 returns `rate_limited`. The shared cooldown doubles from 5 seconds to a maximum of 60 and resets on success. `data.retryAfter` reports remaining seconds rounded up. Queue rejections use their own projected wait.
- Connection failures and HTTP 5xx return `ServiceUnavailable`. ID lookups preserve their specific not-found guidance. Name searches handle misses separately.

### `onebusaway_get_arrivals`

The primary real-time tool — the most common agent query.

**Description:** Real-time arrivals and departures at a stop. Check `status` for `CANCELED` or `cancelled` and `departureEnabled` for trip endings before suggesting a departure. Canceled rows retain their times and display a cancellation. Compare the predicted and scheduled times at this stop separately from the current vehicle deviation.

**Input schema:**
```
stopId: string — Stop ID in agency-prefixed format (e.g. "1_75403" for Metro Transit stop 75403, "40_100239" for Sound Transit).
minutesBefore: integer 0–60 (default 5) — Include arrivals that departed up to this many minutes ago.
minutesAfter: integer 0–240 (default 35) — Include arrivals expected within the next N minutes. Longer horizons belong to onebusaway_get_schedule_for_stop.
```

An empty window's notice suggests raising `minutesAfter` only while the applied value is below 240.

**Output schema:**
```
stopId: string
stopName: string
currentTime: number — Server time as Unix milliseconds, for computing countdown timers.
timezone: string — Validated queried-stop agency zone, otherwise UTC.
arrivals: Array of:
  routeShortName: string
  tripHeadsign: string
  status: string | null — Raw arrival status, independent of the active vehicle’s trip.
  serviceDateMs: number | null — This arrival’s service-day midnight, in Unix ms.
  stopSequence: number | null — Zero-based visit index in the trip schedule. Repeated visits have separate indices.
  arrivalEnabled: boolean | null — False at the first stop of the trip.
  departureEnabled: boolean | null — False at the last stop of the trip.
  predicted: boolean — Real-time prediction availability for this arrival.
  predictedArrivalTime: number | null — Unix ms; null if unpredicted.
  scheduledArrivalTime: number — Unix ms.
  scheduledDepartureTime: number | null — Unix ms, including a supplied time at a terminus.
  predictedDepartureTime: number | null — Positive Unix ms only when predicted and departure is not disabled.
  scheduleDeviation: number | null — Active vehicle deviation in seconds, positive when late. Requires tripStatus.predicted and a supplied deviation.
  lastKnownLocation: { lat: number, lon: number } | null — Last reported coordinates.
  lastLocationUpdateTime: number | null — Last location report in Unix ms.
  vehicleId: string | null
  vehiclePosition: { lat: number, lon: number } | null
  stopsAway: number | null — Queried stop's block sequence minus the vehicle's next stop block sequence. Upstream can also report zero when the offset is unavailable.
  tripId: string — For follow-up onebusaway_get_trip calls.
  routeId: string — For follow-up route calls.
  situationIds: string[]
situations: Array of: — Active service alerts on the stop itself and those referenced by arrivals, each once.
  id: string
  timezone: string — Common valid affected-scope zone, otherwise UTC.
  summary: string
  description: string | null
```

**Error contract:**
```
{ reason: 'stop_not_found', code: NotFound, when: 'Stop ID does not exist on this instance', recovery: 'Search for the stop with onebusaway_find_stops or onebusaway_search_stops to get a valid ID.' }
{ reason: 'rate_limited', code: RateLimited, retryable: true, when: 'No upstream request slot opened within the queue wait cap, or OneBusAway returned a rate limit response', recovery: 'Wait the seconds given in data.retryAfter, then retry.' }
```

Both arrival tools return resolved alerts once and list unresolved IDs once in `notice`, stop-level first, with `onebusaway_get_alert` guidance alongside any clamp or empty-window notice. Arrival-level IDs stay intact. No additional requests are made.

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_stop_context`

**Description:** Stop details, arrivals and full resolved alerts from one `arrivals-and-departures-for-stop` request.

**Input schema:** identical to `onebusaway_get_arrivals` (`stopId`, `minutesBefore`, `minutesAfter`).

**Output schema:**
```
stop: { id, code, name, lat, lon, direction, wheelchairBoarding } | null — Served routes come from onebusaway_get_stop because arrival references cover only the response window. Null when the response omits the stop.
timezone: string — Validated queried-stop agency zone, otherwise UTC.
currentTime: number — Server time as Unix milliseconds.
arrivals: Array — Same shape as onebusaway_get_arrivals.
alerts: Array — Same shape as onebusaway_get_alert; the union of stop-level and arrival-level situation IDs, each once.
```

A referenced alert missing from the response's references is left out, and the `notice` names it for `onebusaway_get_alert`; a null `stop` points to `onebusaway_get_stop`.

**Error contract:** same as `onebusaway_get_arrivals` (`stop_not_found`, `rate_limited`).

**Annotations:** `readOnlyHint: true`

---

### Location searches

Both location tools preserve provider order and the optional `outOfRange` flag. A true value points to `onebusaway_list_agencies` for coverage. Absence means unknown. An overflowing search can return different rows on each call, even zero rows after filtering. There is no offset. Raise `maxCount` below the cap or split the search area at the cap. Coverage, overflow, fallback and clamp notices can coexist.

### `onebusaway_find_stops`

**Description:** Find bus stops near a location. Returns provider matches with distance, direction, served routes and wheelchair boarding status. Use `stopId` values from results to fetch real-time arrivals. Optionally filter by stop code when you know the number on the bus stop sign.

**Input schema:**
```
lat: number — Latitude of the search center.
lon: number — Longitude of the search center.
radius: number (default 300, cap 1600) — Positive half-side of the search square in meters.
maxCount: positive integer (default 100, cap 250) — Requested candidate count.
query: string? — Optional stop code filter (the number printed on the stop sign, e.g. "75403"). OneBusAway considers up to ten code candidates and can return the nearest outside the square. A notice identifies that fallback. Increasing maxCount cannot expand the code candidate set.
```

**Output schema:**
```
stops: Array of:
  id: string — Agency-prefixed stop ID (e.g. "1_75403").
  distanceMeters: number — Rounded distance from the center. Square membership uses unrounded bounds on each axis.
  code: string — The stop code printed on the sign.
  name: string
  lat: number
  lon: number
  direction: string — Compass direction of travel at this stop (e.g. "NW").
  routeIds: string[] — IDs of routes that serve this stop.
  routes: Array of { id: string, shortName: string, agencyId: string } — Summaries for IDs with a route reference, in routeIds order.
  wheelchairBoarding: "ACCESSIBLE" | "NOT_ACCESSIBLE" | "UNKNOWN"
limitExceeded: boolean — Provider overflow.
outOfRange?: boolean — Provider coverage signal.
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_find_routes`

**Description:** Find transit routes near a location, optionally filtered by name or number. Returns routes with their IDs, short names, and descriptions. Use `routeId` values to fetch schedules, vehicles, or stop sequences.

**Input schema:**
```
lat: number
lon: number
radius: number (default 500, cap 1600) — Positive half-side of the search square in meters.
maxCount: positive integer (default 10, cap 50) — Requested candidate count.
latSpan, lonSpan: optional positive numbers — Full box height and width in degrees. Together they replace radius. A lone span is ignored with a notice naming both spans and the applied radius.
query: string? — Filter by route name or number (e.g. "44" or "Link Light Rail").
```

**Output schema:**
```
routes: Array of:
  id: string — Agency-prefixed route ID.
  shortName: string — The number or short name displayed on vehicles (e.g. "44").
  longName: string
  description: string
  agencyId: string
  agencyName: string
  type: number — GTFS route type (3=bus, 1=metro, 2=rail, 4=ferry).
  color: string | null — Route brand color hex (without #).
  url: string | null — Agency schedule page URL.
limitExceeded: boolean — Provider overflow.
outOfRange?: boolean — Provider coverage signal.
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_stop`

**Description:** Fetch details for a specific stop by ID. Returns the stop's name, coordinates, direction, served routes, and wheelchair accessibility.

**Input schema:**
```
stopId: string — Agency-prefixed stop ID (e.g. "1_75403").
```

**Output schema:**
```
id: string — Agency-prefixed stop ID.
code: string — The stop code printed on the sign.
name: string
lat: number
lon: number
direction: string — Compass direction of travel at this stop (e.g. "NW").
routeIds: string[] — IDs of routes that serve this stop, in upstream order.
routes: Array of { id: string, shortName: string, agencyId: string } — Summaries for IDs with a route reference, in routeIds order. Missing references leave the corresponding IDs in routeIds and require a separate route lookup if metadata is needed.
wheelchairBoarding: "ACCESSIBLE" | "NOT_ACCESSIBLE" | "UNKNOWN"
```

**Error contract:**
```
{ reason: 'stop_not_found', code: NotFound, when: 'Stop ID does not exist', recovery: 'Search for the stop with onebusaway_find_stops or onebusaway_search_stops to get a valid ID.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_route`

**Description:** Fetch details for a specific route by ID. Returns short name, description, agency, route type, and schedule URL.

**Input schema:**
```
routeId: string — Agency-prefixed route ID (e.g. "1_100259").
```

**Output schema:**
```
id: string — Agency-prefixed route ID.
shortName: string — The number or short name displayed on vehicles (e.g. "44").
longName: string
description: string
agencyId: string
agencyName: string
type: number — GTFS route type (3=bus, 1=metro, 2=rail, 4=ferry).
color: string | null — Route brand color hex (without #).
url: string | null — Agency schedule page URL.
```

**Error contract:**
```
{ reason: 'route_not_found', code: NotFound, when: 'Route ID does not exist', recovery: 'Look up the route with onebusaway_find_routes or onebusaway_list_routes_for_agency to get a valid ID.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_schedule_for_stop`

**Description:** Scheduled stop times by route and direction. A trip ending here can still have a `scheduledDepartureTime`. Check `lastStop` in `onebusaway_get_schedule_for_route` for that trip and date. The stop timetable’s upstream flags describe block boundaries, so this tool omits them.

**Input schema:**
```
stopId: string — Agency-prefixed stop ID.
date: string? — A real calendar date as YYYY-MM-DD (e.g. "2026-05-23"). Omitted or "" means today in the agency's timezone.
routeId: string? — Exact route ID; blank means omitted, combined with departure bounds using AND.
departureFromMs: integer? — Non-negative inclusive departure lower bound in Unix milliseconds.
departureBeforeMs: integer? — Non-negative exclusive departure upper bound; must exceed the lower bound when both exist.
```

`date` is validated at the schema. OneBusAway parses it leniently — an impossible date such as `2026-99-99` rolls over to another day, an unpadded or datetime form is truncated, and an all-digit value is read as epoch milliseconds — so anything but a real `YYYY-MM-DD` date is rejected before the request.

**Output schema:**
```
stopId: string
stopName: string
serviceDateMs: number — Unchanged upstream `entry.date` in Unix ms: instance-local midnight for an explicit date, query time for omitted/blank dates.
timezone: string — Validated queried-stop agency zone, otherwise UTC.
routes: Array of:
  routeId: string — For follow-up onebusaway_get_route or onebusaway_get_schedule_for_route calls.
  routeShortName: string
  directions: Array of:
    tripHeadsign: string
    departures: Array of:
      scheduledDepartureTime: number — Unix ms.
      tripId: string — For follow-up onebusaway_get_trip calls.
selection?: { routeId?, departureFromMs?, departureBeforeMs?, total, returned } — Stop-time counts before/after local selection.
```

Selectors filter individual stop times and remove empty directions/routes. With no selector, preserve the complete response and omit selection metadata; an empty match succeeds with a notice. Counts refer only to the single upstream response.

**Error contract:**
```
{ reason: 'stop_not_found', code: NotFound, when: 'Stop ID does not exist', recovery: 'Search for the stop with onebusaway_find_stops or onebusaway_search_stops to get a valid ID.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_schedule_for_route`

**Description:** Daily route timetable with trip summaries by default and full stop times on request.

**Input schema:**
```
routeId: string — Agency-prefixed route ID.
date: string? — A real calendar date as YYYY-MM-DD, validated as for onebusaway_get_schedule_for_stop. Omitted or "" means today.
includeStopTimes: boolean (default false) — Return complete stop sequences instead of endpoints and counts.
tripId: string? — Exact trip ID; blank means omitted. Mutually exclusive with departure bounds.
departureFromSec: integer? — Non-negative inclusive GTFS departure lower bound, including values beyond 86400.
departureBeforeSec: integer? — Non-negative exclusive GTFS departure upper bound; must exceed the lower bound when both exist.
```

**Output schema:**
```
routeId: string
routeShortName: string
serviceDateMs: number
timezone: string — Validated referenced-route agency zone, otherwise UTC.
trips: Array of:
  tripId: string — For follow-up onebusaway_get_trip calls.
  tripHeadsign: string
  serviceId: string
  directionId: string | null — Trimmed grouping ID, then trip reference. Preserves "0" and stays null when unresolved in either projection.
  Default summary:
    stopCount: number | null
    firstStop: { stopId: string, stopName: string, departureTime: number | null } | null
    lastStop: { stopId: string, stopName: string, arrivalTime: number | null } | null
  With includeStopTimes:
    stops: Array of: { stopId: string, stopName: string, arrivalTime: number | null, departureTime: number | null }
selection?: { tripId?, departureFromSec?, departureBeforeSec?, total, returned } — Trip counts before/after local selection.
```

Route, stop, headsign and service metadata resolve field by field from references, then legacy entries, then groupings, stop times and ID or empty fallbacks. Enumerate scheduled trips from the legacy entry or its groupings. Group by first-seen direction using the grouping's direction ID, then the trip reference. Sort each group stably by first departure in GTFS seconds, untimed trips last. Append unresolved trips in source order.

Match the exact trip ID or any departure in the half-open interval before projection so a middle stop can select a trip without changing its endpoints. Summaries avoid repeating every intermediate stop for timetable queries. A missing sequence gives a null count, an empty one gives zero, and both have null endpoints. Full mode returns an empty array for either and names missing sequences in a notice. Without selectors return every trip and omit selection metadata. An empty match succeeds with a notice. Missing arrival or departure times remain null. A window returns confirmed matches and names trips with an uncertain match in a notice.

**Error contract:**
```
{ reason: 'route_not_found', code: NotFound, when: 'Route ID does not exist', recovery: 'Look up the route with onebusaway_find_routes or onebusaway_list_routes_for_agency to get a valid ID.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_trip`

**Description:** The requested trip's route and schedule alongside the block's current vehicle status. Carry `tripId` and any non-null `serviceDateMs` from the same arrival or vehicle row.

**Input schema:**
```
tripId: string — Trip ID from an arrivals response or schedule lookup.
serviceDateMs: non-negative integer? — Service date as Unix ms (midnight local time). After midnight the service day may differ from the calendar date. Omitting it uses today.
includeSchedule: boolean (default true) — Whether to include the full stop sequence with times.
```

**Output schema:**
```
tripId: string
routeId: string | null — From the requested trip's reference.
serviceDateMs: number | null — The trip entry's serviceDate in Unix milliseconds, even when the schedule is omitted.
routeShortName: string
tripHeadsign: string
timezone: string — Validated trip-route agency zone, otherwise UTC.
blockId: string | null — For follow-up onebusaway_get_block calls.
status:
  activeTripId: string | null — Trip described by live status when identified upstream.
  blockTripSequence: number | null — Active trip sequence within the block when available. Zero is a valid sequence.
  phase: string — "in_progress" | "layover_before" | "layover_during" | etc.
  status: string | null — Raw status of the active trip, including cancellation.
  predicted: boolean — Real-time prediction availability.
  position: { lat: number, lon: number } | null — May be estimated.
  lastKnownLocation: { lat: number, lon: number } | null
  lastLocationUpdateTime: number | null — Last location report in Unix ms.
  scheduleDeviation: number | null — Seconds late (positive) or early (negative) when predicted and available.
  nextStop: string | null — Stop ID of next stop.
  closestStop: string | null — Stop ID of closest stop.
  vehicleId: string | null
  lastUpdateTime: number | null — Last update of any kind in Unix ms. Missing and zero timestamps become null.
schedule: Array of: { stopId: string, stopName: string, arrivalTime: number, departureTime: number, distanceAlongTripMeters: number } | null
situations: string[] — Active situation IDs.
```

The top-level trip ID and schedule refer to the requested trip. The live status can describe another trip in the same block, including when `includeSchedule` is false. Only attribute cancellation to the requested trip when `activeTripId` matches it. A differing ID does not establish the relative order of the two trips.

**Error contract:**
```
{ reason: 'trip_not_found', code: NotFound, when: 'Trip ID not found or not active for the service date', recovery: 'Verify the tripId from an arrivals response; if the trip has completed, fetch the schedule instead.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_alert`

**Description:** Full detail for one service alert (situation) by ID. OneBusAway's SDK has no situation endpoint, so the service calls `/api/where/situation/{id}.json` directly.

**Input schema:**
```
situationId: string — From onebusaway_get_arrivals (situations[].id or arrivals[].situationIds).
```

**Output schema:**
```
id: string
summary: string
description: string | null
timezone: string — Common valid affected-scope zone, otherwise UTC.
reason: string | null — TPEG reason code.
severity: string | null
consequenceMessage: string | null
affects: Array of: { agencyId?, routeId?, directionId?, stopId?, tripId? } — Keep opposite directions separate, preserve "0" and omit blank direction IDs.
consequences: Array of: { condition?, diversionStopIds? }
activeWindows: Array of: { from?: number, to?: number } — Unix ms.
url: string | null
```

**Error contract:**
```
{ reason: 'situation_not_found', code: NotFound, when: 'Situation ID does not exist on this instance', recovery: 'Obtain situation IDs from onebusaway_get_arrivals.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_block`

**Description:** The ordered sequence of trips one vehicle runs in a service day, with stop times. Block IDs come from `onebusaway_get_trip`.

**Input schema:**
```
blockId: string — From onebusaway_get_trip.
tripId: string? — Exact trip ID; blank means omitted. Mutually exclusive with departure bounds.
departureFromSec: integer? — Non-negative inclusive GTFS departure lower bound, including values beyond 86400.
departureBeforeSec: integer? — Non-negative exclusive GTFS departure upper bound; must exceed the lower bound when both exist.
```

**Output schema:**
```
blockId: string
activeServiceIds: string[] — Calendar IDs required active for the first returned configuration.
inactiveServiceIds: string[] — Calendar IDs required inactive for the first returned configuration.
trips: Array of:
  tripId: string
  routeId: string | null
  routeShortName: string | null — Trip short name, then route shortName, then nullSafeShortName.
  tripHeadsign: string | null
  distanceAlongBlock: number — Meters from block start.
  accumulatedSlackTime: number — Layover seconds before this trip.
  blockStopTimes: Array of: { stopId: string, stopName: string | null, arrivalTime: number, departureTime: number, pickupType?: number, dropOffType?: number } — GTFS seconds from midnight.
alternateConfigurations: Array of: { activeServiceIds: string[], inactiveServiceIds: string[], trips: same trip shape } — Every remaining configuration in upstream order, including empty slots.
selection?: { tripId?, departureFromSec?, departureBeforeSec?, total, returned, configurationCounts: Array of { total, returned } }
```

Top-level fields always describe the first returned configuration; the endpoint accepts no date, and calendar conditions do not establish today's active schedule. Selectors match complete trips independently in every configuration, preserving slots and service IDs. Aggregate counts count trip occurrences, including repeated IDs in different configurations. `configurationCounts[0]` is the top-level slot; each subsequent entry corresponds to the next alternative. Selection metadata is omitted when no selector is supplied.

**Error contract:**
```
{ reason: 'block_not_found', code: NotFound, when: 'Block ID does not exist, or the block has no configuration', recovery: 'Obtain a blockId from onebusaway_get_trip.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_get_vehicles`

**Description:** Fetch a fresh snapshot, filter by route, sort by vehicle ID and page the positioned records. Vehicles can appear or disappear between requests, so pages can repeat or miss a vehicle.

**Input schema:**
```
agencyId: string — Agency namespace of the vehicle IDs to fetch. Obtain it from the prefix of a known vehicleId. It can differ from the route's operating agency.
routeId: string? — Optional raw route ID. Filtering is an exact local match.
limit: positive integer (default 100, cap 2500)
offset: non-negative integer (default 0) — Matching vehicles to skip.
```

**Output schema:**
```
vehicles: Array of:
  vehicleId: string
  status: string | null — Raw status from the vehicle record.
  tripId: string | null
  serviceDateMs: number | null — From tripStatus only when its activeTripId supplies tripId.
  routeId: string | null
  routeShortName: string | null
  tripHeadsign: string | null
  position: { lat: number, lon: number } — May be estimated.
  lastLocationUpdateTime: number | null — Location report time on the vehicle record in Unix ms.
  lastUpdateTime: number — Last vehicle update of any kind in Unix ms.
  phase: string
  scheduleDeviation: number | null
  orientation: number | null — Counter-clockwise degrees from east (0=east, 90=north, 180=west, 270=south), not a compass bearing.
  nextStop: string | null
  predicted: boolean
count: number — Vehicles on this page.
total: number — Matching vehicles with a position before paging.
nextOffset?: number — Present only while more local matches remain.
limitExceeded: boolean — Upstream truncation. Local pages cannot recover omitted vehicles.
omittedWithoutPosition: number — Agency records lacking either latitude or longitude, before route filtering.
omittedWithoutPositionOnRoute: number? — Omitted records whose current trip resolves to the requested route; present with a route filter.
timezone: string — Validated requested-agency zone, otherwise UTC.
```

The current trip is `tripStatus.activeTripId || vehicle.tripId || null`. Its reference alone supplies route and headsign metadata, so an unreferenced active trip retains its ID with null metadata. The route filter and route omission count use that same identity. Missing coordinates exclude a record from positions; zero coordinates remain valid, and status position is not substituted. Omission counts are independent of the page. A past-end page reports exhaustion while retaining the total and any omission or upstream overflow notices.

**Error contract:**
```
{ reason: 'agency_not_found', code: NotFound, when: 'Agency ID does not exist on this instance', recovery: 'Use onebusaway_list_agencies to get valid agency IDs for this instance.' }
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_list_agencies`

**Description:** List all transit agencies served by this OneBusAway instance, with their IDs, names, and coverage center. Agency IDs are needed for `onebusaway_list_routes_for_agency` and `onebusaway_get_vehicles`.

**Input schema:** (none)

**Output schema:**
```
agencies: Array of:
  id: string — Agency ID used in other calls.
  name: string
  url: string
  phone: string | null
  timezone: string
  coverageCenter: { lat: number, lon: number }
  coverageSpan: { latSpan: number, lonSpan: number } — Full latitude and longitude widths in degrees.
limitExceeded: boolean — Upstream overflow. This endpoint has no continuation.
```

**Annotations:** `readOnlyHint: true`, `openWorldHint: false`

---

### `onebusaway_list_routes_for_agency`

**Description:** Filter the returned agency inventory locally, sort by route ID and page the matches. A query with no matches reports the size of the received inventory. A page past the last match reports exhaustion.

**Input schema:**
```
agencyId: string — Agency ID from onebusaway_list_agencies.
query: string? — Case-insensitive literal substring of short name, long name or description. Omit or send "" for all routes.
limit: positive integer (default 500, cap 4000)
offset: non-negative integer (default 0) — Matching routes to skip.
```

**Output schema:**
```
routes: Array of:
  id: string — Agency-prefixed route ID. Use with onebusaway_get_schedule_for_route or onebusaway_get_vehicles.
  shortName: string
  longName: string
  description: string
  type: number — GTFS route type (3=bus, 1=metro, 2=rail, 4=ferry).
  color: string | null
  url: string | null
count: number — Routes on this page.
total: number — Matching routes in the upstream response before paging.
nextOffset?: number — Present while more local matches remain, independent of upstream overflow.
limitExceeded: boolean — Upstream truncation. Local paging cannot recover missing routes.
```

**Error contract:**
```
{ reason: 'blank_query', code: ValidationError, when: 'The query contains only whitespace.', recovery: 'Omit query for the full list or supply a route number or name.' }
{ reason: 'agency_not_found', code: NotFound, when: 'Agency ID does not exist on this instance', recovery: 'Use onebusaway_list_agencies to get valid agency IDs for this instance.' }
```

**Annotations:** `readOnlyHint: true`, `openWorldHint: false`

---

### Name search pagination

Both name searches request a prefix of `offset + applied maxCount` in one call, then slice from `offset`. Deep pages fetch the full prefix. Positions may shift as the provider’s data changes. When overflow accompanies returned rows, pass `nextOffset` with the same query. It advances by the number of rows delivered, including repeated IDs.

OneBusAway can filter a prefix after cutting it. An empty page with overflow has no continuation offset. Raise `maxCount` at that offset if possible, otherwise refine the query and start at zero. Without overflow an empty page means no matches at offset zero or exhaustion at a positive offset.

HTTP 404, envelope code 404 and an empty list are successful misses. Missing data without a 404 signal returns `ServiceUnavailable`. A prefix above 2,147,483,647 fails before dispatch with `ValidationError` and reason `invalid_search_prefix`. Reduce the offset or page size, or refine the query.

### `onebusaway_search_stops`

**Description:** Search for stops by name. To look up a stop sign code, pass the code as `query` with the stop's approximate coordinates to `onebusaway_find_stops`.

**Input schema:**
```
query: string — Stop name fragment (e.g. "University Way").
maxCount: positive integer (default 10, cap 3500) — Maximum rows per page.
offset: non-negative integer (default 0) — Delivered rows to skip.
```

**Output schema:**
```
stops: Array of:
  id: string — Agency-prefixed stop ID. Use with onebusaway_get_arrivals.
  code: string
  name: string
  lat: number
  lon: number
  direction: string
  routeIds: string[]
  routes: Array of { id: string, shortName: string, agencyId: string } — Summaries for IDs with a route reference, in routeIds order.
  wheelchairBoarding: "ACCESSIBLE" | "NOT_ACCESSIBLE" | "UNKNOWN"
nextOffset?: number — Next position when the page advances and overflow is reported.
limitExceeded: boolean — Upstream reports more matches than it returned.
```

**Annotations:** `readOnlyHint: true`

---

### `onebusaway_search_routes`

**Description:** Search for routes by name or number. An empty result can occur for known routes. Try `onebusaway_find_routes` near the service area or `onebusaway_list_routes_for_agency` to verify a route.

**Input schema:**
```
query: string — Route name or number (e.g. "44" or "Link" or "Rapid Ride").
maxCount: positive integer (default 10, cap 6000) — Maximum rows per page.
offset: non-negative integer (default 0) — Delivered rows to skip.
```

**Output schema:**
```
routes: Array of:
  id: string — Agency-prefixed route ID. Use with onebusaway_get_vehicles or onebusaway_get_schedule_for_route.
  shortName: string
  longName: string
  description: string
  agencyId: string
  agencyName: string
  type: number — GTFS route type (3=bus, 1=metro, 2=rail, 4=ferry).
nextOffset?: number — Next position when the page advances and overflow is reported.
limitExceeded: boolean — Upstream reports more matches than it returned.
```

**Annotations:** `readOnlyHint: true`

---

## Workflow Analysis

The core agent workflow for "when's the next bus?" is a two-step chain:

| # | Tool | Purpose |
|:--|:-----|:--------|
| 1 | `onebusaway_find_stops` or `onebusaway_search_stops` | Resolve location or stop name to a stop ID |
| 2 | `onebusaway_get_arrivals` | Fetch real-time predictions using the stop ID |

For "where is the 44 right now?":

| # | Tool | Purpose |
|:--|:-----|:--------|
| 1 | `onebusaway_find_routes` or `onebusaway_list_routes_for_agency` | Resolve the route number to an exact route ID |
| 2 | `onebusaway_find_stops` | Identify a stop served by the route near the service area |
| 3 | `onebusaway_get_arrivals` | Obtain a vehicle ID from a matching arrival when available |
| 4 | `onebusaway_get_vehicles` | Use the vehicle's agency namespace and filter by exact route ID |

For "what's the schedule for route 44 today?":

| # | Tool | Purpose |
|:--|:-----|:--------|
| 1 | `onebusaway_find_routes` or `onebusaway_list_routes_for_agency` | Resolve the route ID |
| 2 | `onebusaway_get_schedule_for_route` | Full day schedule |

For "is my bus late?":

| # | Tool | Purpose |
|:--|:-----|:--------|
| 1 | `onebusaway_get_arrivals` | Get a specific arrival's scheduled and predicted times |
| 2 | `onebusaway_get_trip` (optional) | Deeper vehicle status if needed |

Compare predicted and scheduled arrival times for the delay at the stop. Follow the arrival's trip ID and available service date to `onebusaway_get_trip` for vehicle progress and its `situationIds` to `onebusaway_get_alert` for alert detail.

For "what's happening at this stop?", use `onebusaway_get_stop_context` for the stop summary, arrivals, and alert details from one upstream request.

---

## Design Decisions

### SDK vs. direct HTTP

**Decision: use `onebusaway-sdk`.**

The SDK provides typed methods and a configurable base URL. The service uses the SDK’s generic GET method for situation detail. SDK retries are disabled (`maxRetries: 0`) because each retry consumes a slot in the shared request budget.

### Multi-instance support

**Decision: single config, no per-call override.**

Two env vars (`ONEBUSAWAY_BASE_URL`, `ONEBUSAWAY_API_KEY`) configure the target instance at startup. A per-call `baseUrl` override parameter was considered but rejected: it creates a security surface (SSRF), complicates the service init pattern, and doesn't match any real agent use case — agents don't switch instances mid-session. Users targeting different cities configure a different server instance or use separate env var profiles.

### Search endpoints vs. location-based discovery

**Decision: expose both search and location-based tools as separate tools.**

Location discovery takes coordinates and an optional filter, including the printed code for stops. Text search takes a stop name or a route name or number.

### Real-time vs. scheduled data

**Decision: unified arrivals, separate schedule tools.**

`predicted` indicates real-time prediction availability. A position can be extrapolated, so report `lastKnownLocation` and `lastLocationUpdateTime` separately. Zero location times and incomplete coordinates mean no report. Preserve zero coordinates and a predicted deviation of zero. Without a vehicle prediction, deviation is unknown.

The two schedule tools provide full-day timetables. Arrival flags identify the first and last visits of a trip, independent of pickup and drop-off rules. A missing flag leaves the boundary unknown.

### `arrivals-and-departures-for-location` endpoint

**Decision: omit.**

The SDK exposes `arrivalsAndDeparturesForLocation` which returns arrivals near a lat/lon without a stop ID. This seems convenient but is problematic: it returns a flat list of arrivals from multiple stops, with no clear stop grouping, making the output hard for an agent to reason about. The two-step `find_stops` → `get_arrivals` workflow is only marginally more work and produces cleaner, more actionable output. The location arrivals endpoint is deferred.

### `trips-for-location` endpoint

**Decision: omit.**

For route-wide tracking, use `onebusaway_get_vehicles` with a route filter. The location endpoint can return sparse trip data.

### Timezone and schedule-date semantics

**Decision: resolve timezone from the queried entity and render epochs with an explicit IANA zone.** Stop tools resolve the stop's agency namespace; vehicle results resolve the requested agency; trip and route schedules resolve their referenced route's agency. Each alert, including inline summaries, independently resolves every affected agency, route, trip, and stop scope. A common valid zone is used only when all scopes resolve and agree; otherwise the result carries `UTC`. Existing response references are sufficient evidence; no extra requests are made for timezone enrichment.

Schedule markers remain exact upstream numbers. Stop `serviceDateMs` is the upstream `date`: query time for omitted/blank dates and instance-local midnight for explicit dates. Route `serviceDateMs` preserves the distinct upstream service-date marker, `scheduleDate`. GTFS seconds are not epochs and retain hours beyond 24.

### Service alerts as inline data

**Decision: inline situations into arrivals responses.**

The service joins stop and arrival situation IDs to `references.situations` once. Arrivals expose summaries. Stop context includes full alert details and retains direction-specific scope. Both tools name unresolved IDs for follow-up.

### Resources scope

**Decision: stop and route resources only.**

Resources are a convenience surface for clients that support injectable context. Stop and route metadata are stable, addressable by ID, and frequently referenced across tools — they're a good fit for `onebusaway://stop/{stopId}` and `onebusaway://route/{routeId}`. Trip and vehicle state change too fast to be useful as cacheable resources. Agency metadata is covered by `list_agencies` (no stable single-agency URI pattern needed by agents).

### ID format (agency-prefixed)

**Decision: document the format prominently in all `stopId`/`routeId` parameter descriptions.**

OBA IDs use an `{agencyId}_{localId}` format (e.g. `1_75403` for Metro Transit stop 75403, `40_100239` for Sound Transit route). This is not intuitive. Every tool that accepts or returns an ID will document this format in `.describe()` text with examples. The arrivals and stops-near-location tools both return IDs in this format, so agents chaining calls will see the format in the response.

---

## Known Limitations

- **No trip planning.** OneBusAway does not include routing between origin and destination. Direct users to transitapp.com, Google Maps, or OpenTripPlanner for journey planning.
- **Shared request budget.** Use a registered key for production. Honor the reported cooldown across all callers sharing the instance.
- **Location uncertainty.** A prediction or estimated position alone cannot establish when a vehicle last reported its location.
- **Lookup IDs are instance-specific.** Tool arguments take raw IDs from discovery. Resource template variables are URI-decoded once by the framework before the same validation. Path IDs reject empty values, dot segments, control characters, percent signs, slashes, backslashes, query delimiters, and fragment delimiters. The service encodes accepted IDs once at the SDK boundary. Exact-match selectors compare raw values locally.
- **Static schedules.** Timetables cannot confirm that a trip is operating. Check current arrivals and alerts.
- **Sparse trip data.** Use `onebusaway_get_vehicles` for available positions within a vehicle agency.
- **Shape/polyline data excluded.** Route and trip shape polylines are returned by some endpoints but are omitted from tool outputs — they're large encoded strings that consume context budget without adding decision-making value for an agent. Expose via `onebusaway_get_route` if a mapping use case emerges.

---

## API Reference

### Response envelope

A successful response typically uses this envelope.
```json
{ "code": 200, "currentTime": 1779558930130, "data": {}, "text": "OK", "version": 2 }
```
HTTP status and the envelope’s `code` are distinct. See the shared error contract and the special handling of name-search misses.

### References block

Most responses include a `data.references` block with arrays of agencies, routes, stops, trips and situations that the service indexes by ID. The OBA SDK does not automatically join these; the service layer must manually resolve references from the `references` block into the tool response.

### Timestamps

Arrival and departure epochs, update times and service-day markers use Unix milliseconds. Use `currentTime` from either arrival tool for countdowns. Trip, route and block stop times use GTFS seconds from service-day midnight, including hours beyond 24.

### Stop ID format

`{agencyId}_{localId}` — e.g. `1_75403`. Use the returned ID directly. A printed stop code need not equal the local ID. Agency IDs on the Puget Sound instance: `1` (Metro Transit), `40` (Sound Transit), `3` (Pierce Transit), `29` (Community Transit), `19` (Intercity Transit), `95` (WA State Ferries), `20` (Kitsap Transit), `97` (Everett Transit).

---

## Decisions Log

| Date | Decision | Rationale |
|:-----|:---------|:----------|
| 2026-05-23 | Use `onebusaway-sdk` npm package | Official, TS-native, Stainless-generated from OpenAPI spec; covers all endpoints; built-in retry; `baseURL` override for multi-instance. |
| 2026-05-23 | Disable SDK retries; use service-layer `withRetry` | Prevents double-retry and keeps retry behavior visible in framework telemetry. |
| 2026-05-23 | Single startup config, no per-call `baseUrl` override | Per-call override is an SSRF vector with no real agent use case; multi-city use is a configuration concern, not a runtime concern. |
| 2026-05-23 | Separate `_find_*` (location) and `_search_*` (name) tools | Inputs don't overlap; merging under a `mode` enum complicates the common case without benefit. |
| 2026-05-23 | Unified arrivals tool (real-time + scheduled) | The agent's primary question — "when's the next bus?" — is answered by one call; `predicted` distinguishes real-time predictions from schedule-only estimates. |
| 2026-05-23 | Inline service alerts into arrivals response | Joining `references.situations` into the arrivals response saves a round trip and surfaces the most relevant operational information at the point of use. |
| 2026-05-23 | Omit `arrivals-and-departures-for-location` | Flat multi-stop arrivals list is harder for agents to reason about; `find_stops` + `get_arrivals` is only marginally more work and produces cleaner output. |
| 2026-05-23 | Omit `trips-for-location` | Use `get_vehicles` with a route filter for positioned vehicles. |
| 2026-05-23 | Omit shape/polyline data | Large encoded strings with no decision-making value for an agent; can be added later if a mapping use case emerges. |
| 2026-05-23 | Stop + route resources only | Stop/route metadata is stable and ID-addressable; trip/vehicle state changes too fast for cacheable resources. |
| 2026-09-19 | Pace upstream requests through a process-wide queue instead of retrying | One API key is shared by every caller; a retry spends the same budget that is already exhausted. Supersedes the `withRetry` entry above. |
| 2026-09-24 | Cap `minutesBefore` at 60 and `minutesAfter` at 240 | OneBusAway computes the window in unchecked 32-bit arithmetic. Longer horizons belong to the schedule tools. |
| 2026-09-24 | Schedule `date` must be a real `YYYY-MM-DD` date (blank = today) | OneBusAway parses dates leniently — impossible dates roll over and all-digit values read as epoch ms — so a malformed date silently returned another day's schedule. |
| 2026-09-24 | Upstream HTTP 400 → non-retryable `ValidationError` | A 400 is a rejected input; reporting it as `ServiceUnavailable` invited retries that can never succeed. |
| 2026-09-24 | Expose stop context through `onebusaway_get_stop_context` | The arrivals response carries stop and alert details in one request. Complete served-route metadata comes from `onebusaway_get_stop`. |
