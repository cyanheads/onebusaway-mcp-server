# Changelog

All notable changes to this project. Each entry links to its full per-version file in [changelog/](changelog/).

## [0.7.0](changelog/0.7.x/0.7.0.md) — 2026-12-28

Browse agency alerts beyond the arrival window, inspect stops by destination and filter vehicle reports by vehicle ID or presence of a trip ID.

## [0.6.0](changelog/0.6.x/0.6.0.md) — 2026-12-14 · ⚠️ Breaking · 🛡️ Security

Page stop and route searches, agency routes and vehicles. Check cancellations, departures and location reports separately from predictions.

## [0.5.0](changelog/0.5.x/0.5.0.md) — 2026-12-14 · ⚠️ Breaking

Route timetables now show trip summaries in departure order within each direction. Set includeStopTimes to true for full stop sequences.

## [0.4.0](changelog/0.4.x/0.4.0.md) — 2026-11-13 · ⚠️ Breaking · 🛡️ Security

Require raw lookup IDs and report served routes, active trip status, and applied read limits.

## [0.3.0](changelog/0.3.x/0.3.0.md) — 2026-10-26

Select transit schedules and interpret vehicle identity and agency-local times.

## [0.2.1](changelog/0.2.x/0.2.1.md) — 2026-10-08

Moves to mcp-ts-core 0.13.14: tool arguments sent as numeric or boolean strings, as integers for string fields, or as null optionals are repaired before validation, tool error results carry their request ID, and the Docker image installs production dependencies in a build-platform stage on Bun 1.4.2.

## [0.2.0](changelog/0.2.x/0.2.0.md) — 2026-09-24 · ⚠️ Breaking

New onebusaway_get_stop_context returns a stop's details, arrivals, and full alert detail from one upstream request; get_arrivals now lists stop-level alerts, arrival windows, trip service dates, and schedule dates are validated at the schema, and an upstream 400 is a non-retryable validation error.

## [0.1.15](changelog/0.1.x/0.1.15.md) — 2026-09-19

Every OneBusAway call now runs through a FIFO pacer sized to the shared API-key budget, failing rate_limited with a retryable, retryAfter-carrying error instead of spending an upstream request; adopts mcp-ts-core 0.13.6.

## [0.1.14](changelog/0.1.x/0.1.14.md) — 2026-08-23

Adopts MCP 2026-07-28 and SDK v2 with strict tool inputs, structured search truncation metadata, and sparse OneBusAway response handling.

## [0.1.13](changelog/0.1.x/0.1.13.md) — 2026-07-12

Adds limitExceeded truncation signaling to six collection tools plus find_routes bounding-box search (#18), enforces geographic and positive-count input bounds on four tools (#19), and fixes content[] to preserve exact numeric values and explicit null/empty state across the tool surface (#21).

## [0.1.12](changelog/0.1.x/0.1.12.md) — 2026-07-12

Fixes get_trip dropping blockId and returning an empty routeShortName (#15), get_schedule_for_route returning zero trips on Puget Sound (#20), and the same empty-shortName fallback bug in four more call sites (#23).

## [0.1.11](changelog/0.1.x/0.1.11.md) — 2026-07-12

Fixes rate-limit retry storms and null-response crashes misreported as ServiceUnavailable (#16, #22), adds not-found discovery hints (#17); adopts mcp-ts-core ^0.10.14 with supply-chain hardening — Socket install scanner, 3-day release-age hold, pinned Docker base, SECURITY.md.

## [0.1.10](changelog/0.1.x/0.1.10.md) — 2026-06-20

Adopt @cyanheads/mcp-ts-core ^0.10.9 — fresh-scaffold devcheck guards, the check-dependency-specifiers gate, and plugin-manifest packaging checks; re-sync framework scripts and skills.

## [0.1.9](changelog/0.1.x/0.1.9.md) — 2026-06-12

Adopt @cyanheads/mcp-ts-core ^0.10.6, set explicit server identity, add a Docker healthcheck and an MCPB bundle cleaner.

## [0.1.8](changelog/0.1.x/0.1.8.md) — 2026-06-04

Add Sound Transit Transit Data Terms of Use compliance section to README.

## [0.1.7](changelog/0.1.x/0.1.7.md) — 2026-06-02

Adopt @cyanheads/mcp-ts-core ^0.9.21 — per-request log context fix, secret scrubbing in fetchWithTimeout, and fail-fast retries.

## [0.1.6](changelog/0.1.x/0.1.6.md) — 2026-05-30

Service alert + block schedule tools; error-contract data.reason fix; list-routes-for-agency empty-result notice.

## [0.1.5](changelog/0.1.x/0.1.5.md) — 2026-05-30

Enrichment adoption — find/search/arrivals/schedule/vehicles tools now surface query echoes, result counts, and empty-result guidance in a typed enrichment block reaching both structuredContent and content[] channels.

## [0.1.4](changelog/0.1.x/0.1.4.md) — 2026-05-28

@cyanheads/mcp-ts-core ^0.9.7 → ^0.9.13; HTTP 413 body cap, session-init gate, quieter 401/403/400/404 logging, GET /mcp surfaces keywords; dep refresh; landing requireAuth fix

## [0.1.3](changelog/0.1.x/0.1.3.md) — 2026-05-23

Add hosted server endpoint metadata (remotes block, public URL)

## [0.1.2](changelog/0.1.x/0.1.2.md) — 2026-05-23

Fix get_schedule_for_route crash, search_routes empty-result handling, Dockerfile + package.json standardization

## [0.1.1](changelog/0.1.x/0.1.1.md) — 2026-05-23

OneBusAway transit API — 13 tools, 2 resources, real-time arrivals, routes, stops, and vehicles

## [0.1.0](changelog/0.1.x/0.1.0.md) — 2026-05-23

Initial release — 13 tools and 2 resources for OneBusAway transit data via onebusaway-sdk
