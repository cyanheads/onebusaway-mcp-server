/**
 * @fileoverview OneBusAway SDK wrapper service. Initializes the SDK client, paces
 * every upstream request against the shared API key budget, and exposes typed
 * methods for all API operations used by the tool handlers.
 * @module services/onebusaway/onebusaway-service
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import {
  McpError,
  notFound,
  rateLimited,
  serviceUnavailable,
  validationError,
} from '@cyanheads/mcp-ts-core/errors';
import { createPacer, type Pacer } from '@cyanheads/mcp-ts-core/utils';
import OnebusawaySDK from 'onebusaway-sdk';
import type { ServerConfig } from '@/config/server-config.js';
import { encodeOneBusAwayId } from './identifier.js';
import { mapRouteTrips, type RouteScheduleData } from './route-schedule.js';
import type {
  Agency,
  ArrivalEntry,
  ArrivalsResult,
  BlockConfiguration,
  BlockResult,
  Route,
  RouteScheduleResult,
  Situation,
  SituationDetail,
  Stop,
  StopContextResult,
  StopRoute,
  StopScheduleResult,
  StopScheduleRoute,
  StopSelectors,
  StopSummary,
  TripResult,
  TripSelectors,
  VehicleEntry,
} from './types.js';

/**
 * Back-off the pacer holds its shared gate for after an upstream rate limit —
 * `baseMs` on the first, doubling per consecutive limit up to `maxMs`.
 */
const COOLDOWN = { baseMs: 5_000, maxMs: 60_000 };

/** Seconds a caller is told to wait after an upstream rate limit: the first gate hold. */
const COOLDOWN_SECONDS = COOLDOWN.baseMs / 1000;

/** Absolute backpressure — an arrival behind this many waiters is shed instead of queued. */
const MAX_QUEUE_DEPTH = 200;

type ServiceConfig = Pick<
  ServerConfig,
  'apiKey' | 'baseUrl' | 'rateLimitRequests' | 'rateLimitWindowMs' | 'rateLimitMaxWaitMs'
>;

/** Maps wheelchair_boarding string/number to the canonical enum value. */
function normalizeWheelchair(raw: string | undefined): 'ACCESSIBLE' | 'NOT_ACCESSIBLE' | 'UNKNOWN' {
  if (raw === '1' || raw === 'ACCESSIBLE') return 'ACCESSIBLE';
  if (raw === '2' || raw === 'NOT_ACCESSIBLE') return 'NOT_ACCESSIBLE';
  return 'UNKNOWN';
}

type RawStop = {
  id: string;
  code?: string;
  name: string;
  lat: number;
  lon: number;
  direction?: string;
  routeIds: string[];
  wheelchairBoarding?: string;
};

/** Builds the stop fields common to stop and arrivals responses. */
function normalizeStopSummary(raw: RawStop): StopSummary {
  return {
    id: raw.id,
    code: raw.code ?? '',
    name: raw.name,
    lat: raw.lat,
    lon: raw.lon,
    direction: raw.direction ?? '',
    wheelchairBoarding: normalizeWheelchair(raw.wheelchairBoarding),
  };
}

/** Indexes the route metadata available in one stop response. */
function indexStopRoutes(
  references: ReadonlyArray<{
    id: string;
    agencyId: string;
    shortName?: string;
    nullSafeShortName?: string;
  }> = [],
): Map<string, StopRoute> {
  return new Map(
    references.map((route) => [
      route.id,
      {
        id: route.id,
        agencyId: route.agencyId,
        shortName: firstNonEmpty(route.shortName, route.nullSafeShortName),
      },
    ]),
  );
}

/** Resolves only the served routes present in the same response. */
function normalizeStop(raw: RawStop, routeMap: ReadonlyMap<string, StopRoute>): Stop {
  return {
    ...normalizeStopSummary(raw),
    routeIds: [...raw.routeIds],
    routes: raw.routeIds.flatMap((id) => {
      const route = routeMap.get(id);
      return route ? [route] : [];
    }),
  };
}

/** Builds a Route domain object from raw References.Route + optional agency name. */
function normalizeRoute(
  raw: {
    id: string;
    agencyId: string;
    type: number;
    shortName?: string;
    nullSafeShortName?: string;
    longName?: string;
    description?: string;
    color?: string;
    url?: string;
  },
  agencyName: string,
): Route {
  return {
    id: raw.id,
    shortName: firstNonEmpty(raw.shortName, raw.nullSafeShortName),
    longName: raw.longName ?? '',
    description: raw.description ?? '',
    agencyId: raw.agencyId,
    agencyName,
    type: raw.type,
    color: raw.color ?? null,
    url: raw.url ?? null,
  };
}

/**
 * First non-empty string among the candidates, or `''` if none qualifies. OBA
 * populates `nullSafeShortName` precisely when `shortName` is the empty string,
 * so a plain `??` chain wrongly stops at `''` and never reaches the fallback —
 * this skips empty strings the way `??` skips null/undefined.
 */
function firstNonEmpty(...values: Array<string | null | undefined>): string {
  for (const v of values) {
    if (v) return v;
  }
  return '';
}

/** Keep opaque reference values verbatim, including spaces within a nonblank ID. */
function nonBlank(value: string | null | undefined): string | null {
  return value?.trim() ? value : null;
}

/** Omit blank trip IDs and absent bounds, leaving selector-free calls unchanged. */
function tripSelectors(params: TripSelectors): TripSelectors | undefined {
  const selectors: TripSelectors = {
    ...(params.tripId?.trim() && { tripId: params.tripId }),
    ...(params.departureFromSec !== undefined && { departureFromSec: params.departureFromSec }),
    ...(params.departureBeforeSec !== undefined && {
      departureBeforeSec: params.departureBeforeSec,
    }),
  };
  return Object.keys(selectors).length > 0 ? selectors : undefined;
}

/** Match whole trips by exact identity or any departure in the half-open interval. */
function matchesTrip(
  tripId: string,
  stops: Array<{ departureTime: number | null }>,
  selectors: TripSelectors,
): boolean {
  if (selectors.tripId !== undefined) return tripId === selectors.tripId;
  return stops.some(
    (stop) =>
      stop.departureTime !== null &&
      (selectors.departureFromSec === undefined ||
        stop.departureTime >= selectors.departureFromSec) &&
      (selectors.departureBeforeSec === undefined ||
        stop.departureTime < selectors.departureBeforeSec),
  );
}

/**
 * Discovery guidance surfaced on not-found errors as `data.recovery.hint`, keyed
 * by contract reason. The not-found error is the moment a caller is provably
 * holding a bad ID, so the pointer to the tool that yields a valid one belongs
 * here — on the error path where the misuse surfaces — not only in the tool
 * description. The framework mirrors `data.recovery.hint` into the client's text
 * surface automatically.
 */
const NOT_FOUND_HINTS: Record<string, string> = {
  stop_not_found:
    'Use onebusaway_find_stops to look up a stop by location and optional code, or onebusaway_search_stops to look up a stop by name.',
  route_not_found:
    'Use onebusaway_find_routes to look up a route by location or onebusaway_list_routes_for_agency to list routes by agency. Pass the resulting route ID.',
  agency_not_found: 'Use the agency ID returned by onebusaway_list_agencies.',
  trip_not_found:
    'Use a tripId from onebusaway_get_arrivals. For a completed trip, call onebusaway_get_schedule_for_route with its routeId, date (YYYY-MM-DD), tripId and includeStopTimes set to true.',
  block_not_found: 'A blockId comes from onebusaway_get_trip — the trip carries its blockId.',
  situation_not_found: 'A situationId comes from onebusaway_get_arrivals (situations[].id).',
};

/**
 * Builds the `data` payload for a not-found error: the offending id, the contract
 * reason, and — when one is registered for the reason — the discovery hint.
 */
function notFoundData(id: string, reason: string): Record<string, unknown> {
  const hint = NOT_FOUND_HINTS[reason];
  return { id, reason, ...(hint && { recovery: { hint } }) };
}

/** The stop and time window for an arrivals-and-departures-for-stop request. */
type ArrivalsParams = { stopId: string; minutesBefore?: number; minutesAfter?: number };

/** An arrivals-and-departures-for-stop response body, including the stop-level fields SDK 1.21's type omits. */
type ArrivalsData = OnebusawaySDK.ArrivalAndDepartureListResponse['data'] & {
  entry: { situationIds?: string[] };
};

/** A situation as OneBusAway serves it — `/situation/{id}` entries and `references.situations` share this shape. */
type RawSituation = {
  id: string;
  summary?: { value?: string };
  description?: { value?: string };
  reason?: string;
  severity?: string;
  consequenceMessage?: string;
  allAffects?: Array<{ agencyId?: string; routeId?: string; stopId?: string; tripId?: string }>;
  consequences?: Array<{
    condition?: string;
    conditionDetails?: { diversionStopIds?: string[] };
  }>;
  activeWindows?: Array<{ from?: number; to?: number }>;
  url?: { value?: string };
};

/** Agency and entity relationships available in a response's reference tables. */
type TimezoneReferences = {
  agencies?: Array<{ id: string; timezone?: string }>;
  routes?: Array<{ id: string; agencyId?: string }>;
  trips?: Array<{ id: string; routeId?: string }>;
};

/** Stop identifiers carry their agency namespace before the first underscore. */
function stopAgencyId(stopId: string): string | undefined {
  return stopId.includes('_') ? stopId.split('_')[0] : undefined;
}

/** Missing or invalid agency zones stay explicitly UTC. */
function agencyTimezone(
  refs: TimezoneReferences | undefined,
  agencyId: string | undefined,
): string {
  const zone = refs?.agencies?.find((agency) => agency.id === agencyId)?.timezone;
  if (!zone || zone.startsWith('+') || zone.startsWith('-')) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return 'UTC';
  }
}

/** A scoped alert uses a local zone only when every affected entity resolves and agrees. */
function situationTimezone(entry: RawSituation, refs: TimezoneReferences | undefined): string {
  const agencies = new Map(refs?.agencies?.map((agency) => [agency.id, agency]));
  const routes = new Map(refs?.routes?.map((route) => [route.id, route]));
  const trips = new Map(refs?.trips?.map((trip) => [trip.id, trip]));
  const zones: string[] = [];
  for (const affect of entry.allAffects ?? []) {
    const ids: Array<string | undefined> = [];
    if (affect.agencyId) ids.push(affect.agencyId);
    if (affect.routeId) ids.push(routes.get(affect.routeId)?.agencyId);
    if (affect.tripId) ids.push(routes.get(trips.get(affect.tripId)?.routeId ?? '')?.agencyId);
    if (affect.stopId) ids.push(stopAgencyId(affect.stopId));
    if (ids.length === 0) return 'UTC';
    for (const id of ids) {
      const zone = id ? agencies.get(id)?.timezone : undefined;
      if (!zone || agencyTimezone(refs, id) !== zone) return 'UTC';
      zones.push(zone);
    }
  }
  const first = zones[0];
  return first !== undefined && zones.every((zone) => zone === first) ? first : 'UTC';
}

/** Maps full alert detail, dropping empty affected IDs and resolving its own timezone. */
function toSituationDetail(entry: RawSituation, refs?: TimezoneReferences): SituationDetail {
  return {
    timezone: situationTimezone(entry, refs),
    id: entry.id,
    summary: entry.summary?.value ?? '',
    description: entry.description?.value ?? null,
    reason: entry.reason ?? null,
    severity: entry.severity ?? null,
    consequenceMessage: entry.consequenceMessage ?? null,
    affects: (entry.allAffects ?? []).map((a) => ({
      ...(a.agencyId && { agencyId: a.agencyId }),
      ...(a.routeId && { routeId: a.routeId }),
      ...(a.stopId && { stopId: a.stopId }),
      ...(a.tripId && { tripId: a.tripId }),
    })),
    consequences: (entry.consequences ?? []).map((c) => ({
      ...(c.condition && { condition: c.condition }),
      ...(c.conditionDetails?.diversionStopIds?.length && {
        diversionStopIds: c.conditionDetails.diversionStopIds,
      }),
    })),
    activeWindows: entry.activeWindows ?? [],
    url: entry.url?.value ?? null,
  };
}

/** Maps every upstream arrival at the stop to the domain shape, naming routes from the response's references. */
function mapArrivals(data: ArrivalsData): ArrivalEntry[] {
  const routeMap = new Map(data.references.routes.map((r) => [r.id, r]));
  return data.entry.arrivalsAndDepartures.map((ad) => {
    const routeRef = routeMap.get(ad.routeId);
    const status = ad.tripStatus;
    const predicted = ad.predicted ?? false;

    return {
      routeShortName: firstNonEmpty(
        ad.routeShortName,
        routeRef?.shortName,
        routeRef?.nullSafeShortName,
        ad.routeId,
      ),
      tripHeadsign: ad.tripHeadsign,
      predicted,
      predictedArrivalTime:
        predicted && ad.predictedArrivalTime > 0 ? ad.predictedArrivalTime : null,
      scheduledArrivalTime: ad.scheduledArrivalTime,
      scheduleDeviation: status?.scheduleDeviation ?? 0,
      vehicleId: status?.vehicleId ?? null,
      vehiclePosition:
        status?.position?.lat != null && status?.position?.lon != null
          ? { lat: status.position.lat, lon: status.position.lon }
          : null,
      stopsAway: ad.numberOfStopsAway,
      tripId: ad.tripId,
      routeId: ad.routeId,
      situationIds: ad.situationIds ?? [],
    };
  });
}

/**
 * Splits the stop's situation IDs into resolved situations and unresolved IDs. The
 * IDs are the unique union of the stop-level `entry.situationIds` (alerts on the
 * stop itself, or on a route with no arrival in the window) and every arrival's
 * own `situationIds` — stop-level first, each ID once.
 */
function collectSituations(
  data: ArrivalsData,
  arrivals: ArrivalEntry[],
): { situations: RawSituation[]; unresolvedIds: string[] } {
  const situationMap = new Map(data.references.situations.map((s) => [s.id, s]));
  const ids = new Set([
    ...(data.entry.situationIds ?? []),
    ...arrivals.flatMap((a) => a.situationIds),
  ]);
  const situations: RawSituation[] = [];
  const unresolvedIds: string[] = [];
  for (const id of ids) {
    const situation = situationMap.get(id);
    if (situation) situations.push(situation);
    else unresolvedIds.push(id);
  }
  return { situations, unresolvedIds };
}

/** Translate upstream rate limits inside the pacer, before returning to any waiters. */
function checkRateLimit(err: unknown): void {
  if (err instanceof OnebusawaySDK.RateLimitError) {
    /**
     * `retryAfter` is the hint the pacer honors when it closes its shared gate, so
     * the number the caller is given and the pause queued calls take are the same
     * one. Consecutive limits double the pause; a caller that returns early is
     * re-queued behind the gate rather than sent upstream.
     */
    throw rateLimited(
      `OneBusAway rate limit reached. Queued requests pause ${COOLDOWN_SECONDS}s before the next upstream call.`,
      {
        reason: 'rate_limited',
        retryable: true,
        retryAfter: COOLDOWN_SECONDS,
        recovery: {
          hint: `Retry in ${COOLDOWN_SECONDS}s. A single upstream API key is shared across all callers, so the limit is a global budget — calls made sooner queue behind the same pause rather than reaching OneBusAway.`,
        },
      },
      { cause: err },
    );
  }
}

/** Classifies SDK errors to McpError subclasses. Re-throws McpErrors as-is. */
function classifyError(
  err: unknown,
  entityType: string,
  entityId: string,
  notFoundReason?: string,
): never {
  if (err instanceof McpError) throw err;
  if (err instanceof OnebusawaySDK.NotFoundError) {
    throw notFound(
      `${entityType} "${entityId}" not found.`,
      notFoundReason ? notFoundData(entityId, notFoundReason) : { id: entityId },
    );
  }
  checkRateLimit(err);
  if (err instanceof OnebusawaySDK.APIConnectionError) {
    throw serviceUnavailable('Cannot connect to OneBusAway API.', {}, { cause: err });
  }
  if (err instanceof OnebusawaySDK.BadRequestError) {
    // The SDK message is `400 <upstream body>`, which carries OBA's `fieldErrors` naming the rejected input.
    throw validationError(
      `OneBusAway rejected the request as invalid: ${err.message}`,
      {
        retryable: false,
        recovery: {
          hint: 'Correct the input named in the field errors and call again — the same request is rejected every time.',
        },
      },
      { cause: err },
    );
  }
  throw serviceUnavailable(
    `OneBusAway API error: ${err instanceof Error ? err.message : String(err)}`,
    {},
    { cause: err instanceof Error ? err : undefined },
  );
}

/**
 * Restates a pacer shed under the `rate_limited` reason every tool declares.
 * `pacer_shed` is framework vocabulary; callers branch on the contract reason, and
 * `retryAfter` carries the seconds until the window frees a slot.
 */
function shedAsRateLimited(err: McpError): McpError {
  const { queueDepth, retryAfter } = err.data as { queueDepth: number; retryAfter: number };
  return rateLimited(
    `No OneBusAway request slot opened within the queue wait cap. The next slot frees in ${retryAfter}s.`,
    {
      reason: 'rate_limited',
      retryable: true,
      retryAfter,
      queueDepth,
      recovery: {
        hint: `Retry in ${retryAfter}s. A single upstream API key is shared across all callers, so slots free on the rate window rather than on demand — spacing calls out clears the queue.`,
      },
    },
    { cause: err },
  );
}

export class OneBusAwayService {
  private readonly client: OnebusawaySDK;
  private readonly pacer: Pacer;
  private readonly maxWaitMs: number;

  constructor(config: ServiceConfig) {
    this.client = new OnebusawaySDK({
      apiKey: config.apiKey,
      baseURL: config.baseUrl,
      maxRetries: 0, // One pacer slot buys one upstream attempt.
    });
    this.maxWaitMs = config.rateLimitMaxWaitMs;
    this.pacer = createPacer({
      name: 'onebusaway',
      limits: [{ requests: config.rateLimitRequests, perMs: config.rateLimitWindowMs }],
      maxQueueDepth: MAX_QUEUE_DEPTH,
      cooldown: COOLDOWN,
    });
  }

  /** Releases the pacer's dispatch timer and rejects its queued waiters. */
  dispose(): void {
    this.pacer.dispose();
  }

  /**
   * Runs one upstream request through the process-wide pacer. Error classification
   * happens inside the task on purpose: the `RateLimited` it raises has to cross
   * `pacer.run` for the pacer to close its cooldown gate for every queued caller.
   * Cancellation removes queued requests. A dispatched request runs to completion.
   */
  private async paced<T>(ctx: Pick<Context, 'signal'>, task: () => Promise<T>): Promise<T> {
    try {
      return await this.pacer.run(task, { signal: ctx.signal, maxWaitMs: this.maxWaitMs });
    } catch (err) {
      if (err instanceof McpError && (err.data as { reason?: string })?.reason === 'pacer_shed') {
        throw shedAsRateLimited(err);
      }
      throw err;
    }
  }

  /**
   * Each SDK operation owns a typed map keyed by its actual arguments. Query
   * objects are built in fixed field order below. Only the raw read is shared,
   * so each caller still maps the reply and applies its own local selectors.
   */
  private share<Args extends unknown[], T>(load: (...args: Args) => Promise<T>) {
    const pending = new Map<
      string,
      {
        queue: { controller: AbortController; waiters: number; started: boolean };
        result: Promise<T>;
      }
    >();
    return async ({ signal }: Context, ...args: Args): Promise<T> => {
      signal.throwIfAborted();
      const key = JSON.stringify(args);
      let entry = pending.get(key);
      if (!entry) {
        const controller = new AbortController();
        const queue = { controller, waiters: 0, started: false };
        const result = this.paced(controller, async () => {
          queue.started = true;
          try {
            return await load(...args);
          } catch (err) {
            checkRateLimit(err);
            throw err;
          }
        }).finally(() => {
          // An aborted queue entry may already have a replacement under this key.
          if (pending.get(key)?.queue === queue) pending.delete(key);
        });
        entry = { queue, result };
        pending.set(key, entry);
      }
      const { queue } = entry;
      // Pacer failures are already classified. Give each caller its own recovery data.
      const result = entry.result.catch((error: unknown) => {
        if (!(error instanceof McpError)) throw error;
        throw new McpError(error.code, error.message, structuredClone(error.data), {
          cause: error.cause,
        });
      });
      if (queue.started) return result;
      queue.waiters++;
      const cancelled = Promise.withResolvers<never>();
      const onAbort = () => {
        if (queue.started) return;
        cancelled.reject(signal.reason);
        if (--queue.waiters === 0) {
          pending.delete(key);
          queue.controller.abort(signal.reason);
        }
      };
      signal.addEventListener('abort', onAbort, { once: true });
      try {
        return await Promise.race([result, cancelled.promise]);
      } finally {
        signal.removeEventListener('abort', onAbort);
      }
    };
  }

  private readonly reads = {
    agencies: this.share(() => this.client.agenciesWithCoverage.list()),
    agencyRoutes: this.share((id: string) => this.client.routesForAgency.list(id)),
    stop: this.share((id: string) => this.client.stop.retrieve(id)),
    route: this.share((id: string) => this.client.route.retrieve(id)),
    block: this.share((id: string) => this.client.block.retrieve(id)),
    nearbyStops: this.share((query: OnebusawaySDK.StopsForLocationListParams) =>
      this.client.stopsForLocation.list(query),
    ),
    nearbyRoutes: this.share((query: OnebusawaySDK.RoutesForLocationListParams) =>
      this.client.routesForLocation.list(query),
    ),
    searchStops: this.share((query: OnebusawaySDK.SearchForStopListParams) =>
      this.client.searchForStop.list(query),
    ),
    searchRoutes: this.share((query: OnebusawaySDK.SearchForRouteListParams) =>
      this.client.searchForRoute.list(query),
    ),
    stopSchedule: this.share((id: string, query: OnebusawaySDK.ScheduleForStopRetrieveParams) =>
      this.client.scheduleForStop.retrieve(id, query),
    ),
    routeSchedule: this.share((id: string, query: OnebusawaySDK.ScheduleForRouteRetrieveParams) =>
      this.client.scheduleForRoute.retrieve(id, query),
    ),
  };

  // ----- Agencies -----

  async listAgencies(ctx: Context): Promise<{ agencies: Agency[]; limitExceeded: boolean }> {
    ctx.log.debug('listAgencies');
    try {
      const resp = await this.reads.agencies(ctx);
      if (!resp?.data) throw serviceUnavailable('OneBusAway returned no agency-coverage data.');
      const refs = resp.data.references;
      const agencyMap = new Map(refs.agencies.map((a) => [a.id, a]));

      const agencies = resp.data.list.map((item) => {
        const agencyRef = agencyMap.get(item.agencyId);
        return {
          id: item.agencyId,
          name: agencyRef?.name ?? item.agencyId,
          url: agencyRef?.url ?? '',
          phone: agencyRef?.phone ?? null,
          timezone: agencyRef?.timezone ?? '',
          coverageCenter: { lat: item.lat, lon: item.lon },
          coverageSpan: { latSpan: item.latSpan, lonSpan: item.lonSpan },
        };
      });
      return { agencies, limitExceeded: resp.data.limitExceeded ?? false };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'agencies', 'list');
    }
  }

  // ----- Stops -----

  async findStops(
    params: { lat: number; lon: number; radius?: number; query?: string },
    ctx: Context,
  ): Promise<{ stops: Stop[]; limitExceeded: boolean }> {
    ctx.log.debug('findStops', { lat: params.lat, lon: params.lon });
    try {
      const resp = await this.reads.nearbyStops(ctx, {
        lat: params.lat,
        lon: params.lon,
        ...(params.radius != null && { radius: params.radius }),
        ...(params.query && { query: params.query }),
      });
      if (!resp?.data)
        throw serviceUnavailable('OneBusAway returned no data for the stops-for-location query.');
      const routeMap = indexStopRoutes(resp.data.references?.routes);
      return {
        stops: resp.data.list.map((stop) => normalizeStop(stop, routeMap)),
        limitExceeded: resp.data.limitExceeded ?? false,
      };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'stops-for-location', 'query');
    }
  }

  async getStop(stopId: string, ctx: Context): Promise<Stop> {
    ctx.log.debug('getStop', { stopId });
    try {
      const resp = await this.reads.stop(ctx, encodeOneBusAwayId(stopId));
      if (!resp?.data?.entry)
        throw notFound(`stop "${stopId}" not found.`, notFoundData(stopId, 'stop_not_found'));
      return normalizeStop(resp.data.entry, indexStopRoutes(resp.data.references?.routes));
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'stop', stopId, 'stop_not_found');
    }
  }

  async searchStops(
    params: { query: string; maxCount?: number },
    ctx: Context,
  ): Promise<{ stops: Stop[]; limitExceeded: boolean }> {
    ctx.log.debug('searchStops', { query: params.query });
    try {
      const resp = await this.reads.searchStops(ctx, {
        input: params.query,
        ...(params.maxCount != null && { maxCount: params.maxCount }),
      });
      if (!resp?.data) return { stops: [], limitExceeded: false };
      const routeMap = indexStopRoutes(resp.data.references?.routes);
      return {
        stops: resp.data.list.map((stop) => normalizeStop(stop, routeMap)),
        limitExceeded: resp.data.limitExceeded ?? false,
      };
    } catch (err) {
      // Search 404s carry no information beyond an empty result.
      if (err instanceof OnebusawaySDK.NotFoundError) return { stops: [], limitExceeded: false };
      ctx.signal.throwIfAborted();
      classifyError(err, 'search/stop', params.query);
    }
  }

  // ----- Routes -----

  async findRoutes(
    params: {
      lat: number;
      lon: number;
      radius?: number;
      latSpan?: number;
      lonSpan?: number;
      query?: string;
    },
    ctx: Context,
  ): Promise<{ routes: Route[]; limitExceeded: boolean }> {
    ctx.log.debug('findRoutes', { lat: params.lat, lon: params.lon });
    try {
      const resp = await this.reads.nearbyRoutes(ctx, {
        lat: params.lat,
        lon: params.lon,
        ...(params.radius != null && { radius: params.radius }),
        ...(params.latSpan != null && { latSpan: params.latSpan }),
        ...(params.lonSpan != null && { lonSpan: params.lonSpan }),
        ...(params.query && { query: params.query }),
      });
      if (!resp?.data)
        throw serviceUnavailable('OneBusAway returned no data for the routes-for-location query.');
      const agencyMap = new Map(resp.data.references.agencies.map((a) => [a.id, a]));
      const routes = resp.data.list.map((r) =>
        normalizeRoute(r, agencyMap.get(r.agencyId)?.name ?? r.agencyId),
      );
      return { routes, limitExceeded: resp.data.limitExceeded ?? false };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'routes-for-location', 'query');
    }
  }

  async getRoute(routeId: string, ctx: Context): Promise<Route> {
    ctx.log.debug('getRoute', { routeId });
    try {
      const resp = await this.reads.route(ctx, encodeOneBusAwayId(routeId));
      if (!resp?.data)
        throw notFound(`route "${routeId}" not found.`, notFoundData(routeId, 'route_not_found'));
      const { entry, references } = resp.data;
      const agency = references.agencies.findLast((a) => a.id === entry.agencyId);
      return normalizeRoute(entry, agency?.name ?? entry.agencyId);
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'route', routeId, 'route_not_found');
    }
  }

  async listRoutesForAgency(
    agencyId: string,
    ctx: Context,
  ): Promise<{ routes: Route[]; limitExceeded: boolean }> {
    ctx.log.debug('listRoutesForAgency', { agencyId });
    try {
      const resp = await this.reads.agencyRoutes(ctx, encodeOneBusAwayId(agencyId));
      if (!resp?.data)
        throw notFound(
          `agency "${agencyId}" not found.`,
          notFoundData(agencyId, 'agency_not_found'),
        );
      // routes-for-agency references block may not include the agency itself
      const agencyName =
        resp.data.references.agencies.find((a) => a.id === agencyId)?.name ?? agencyId;
      const routes = resp.data.list.map((r) => normalizeRoute(r, agencyName));
      return { routes, limitExceeded: resp.data.limitExceeded ?? false };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'agency', agencyId, 'agency_not_found');
    }
  }

  async searchRoutes(
    params: { query: string; maxCount?: number },
    ctx: Context,
  ): Promise<{ routes: Route[]; limitExceeded: boolean }> {
    ctx.log.debug('searchRoutes', { query: params.query });
    try {
      const resp = await this.reads.searchRoutes(ctx, {
        input: params.query,
        ...(params.maxCount != null && { maxCount: params.maxCount }),
      });
      if (!resp?.data) return { routes: [], limitExceeded: false };
      const agencyMap = new Map(resp.data.references.agencies.map((a) => [a.id, a]));
      const routes = resp.data.list.map((r) =>
        normalizeRoute(r, agencyMap.get(r.agencyId)?.name ?? r.agencyId),
      );
      return { routes, limitExceeded: resp.data.limitExceeded ?? false };
    } catch (err) {
      // Search 404s carry no information beyond an empty result.
      if (err instanceof OnebusawaySDK.NotFoundError) return { routes: [], limitExceeded: false };
      ctx.signal.throwIfAborted();
      classifyError(err, 'search/route', params.query);
    }
  }

  // ----- Arrivals -----

  /**
   * Issues one paced arrivals-and-departures-for-stop request and maps the body
   * with `map`. Mapping runs inside the classified block, so a malformed body
   * surfaces the same way for every caller.
   */
  private arrivalsForStop<T>(
    params: ArrivalsParams,
    ctx: Context,
    map: (data: ArrivalsData, currentTime: number) => T,
  ): Promise<T> {
    return this.paced(ctx, async () => {
      try {
        const resp = await this.client.arrivalAndDeparture.list(encodeOneBusAwayId(params.stopId), {
          ...(params.minutesBefore != null && { minutesBefore: params.minutesBefore }),
          ...(params.minutesAfter != null && { minutesAfter: params.minutesAfter }),
        });
        if (!resp?.data)
          throw notFound(
            `stop "${params.stopId}" not found.`,
            notFoundData(params.stopId, 'stop_not_found'),
          );
        return map(resp.data, resp.currentTime);
      } catch (err) {
        classifyError(err, 'stop', params.stopId, 'stop_not_found');
      }
    });
  }

  getArrivals(params: ArrivalsParams, ctx: Context): Promise<ArrivalsResult> {
    ctx.log.debug('getArrivals', { stopId: params.stopId });
    return this.arrivalsForStop(params, ctx, (data, currentTime) => {
      const stopRef = data.references.stops.find((s) => s.id === params.stopId);
      const arrivals = mapArrivals(data);
      const situations: Situation[] = collectSituations(data, arrivals).situations.map((s) => ({
        id: s.id,
        summary: s.summary?.value ?? '',
        description: s.description?.value ?? null,
        timezone: situationTimezone(s, data.references),
      }));

      return {
        stopId: params.stopId,
        stopName: stopRef?.name ?? params.stopId,
        currentTime,
        timezone: agencyTimezone(data.references, stopAgencyId(params.stopId)),
        arrivals,
        situations,
      };
    });
  }

  /**
   * Stop details, arrivals, and full alert detail from the single arrivals
   * request — its references already carry the queried stop and every referenced
   * situation. Arrivals references only cover routes relevant to that response.
   */
  getStopContext(params: ArrivalsParams, ctx: Context): Promise<StopContextResult> {
    ctx.log.debug('getStopContext', { stopId: params.stopId });
    return this.arrivalsForStop(params, ctx, (data, currentTime) => {
      const stopRef = data.references.stops.find((s) => s.id === params.stopId);
      const arrivals = mapArrivals(data);
      const { situations, unresolvedIds } = collectSituations(data, arrivals);

      return {
        stop: stopRef ? normalizeStopSummary(stopRef) : null,
        currentTime,
        timezone: agencyTimezone(data.references, stopAgencyId(params.stopId)),
        arrivals,
        alerts: situations.map((situation) => toSituationDetail(situation, data.references)),
        unresolvedSituationIds: unresolvedIds,
      };
    });
  }

  // ----- Trip -----

  getTrip(
    params: { tripId: string; serviceDate?: number; includeSchedule?: boolean },
    ctx: Context,
  ): Promise<TripResult> {
    ctx.log.debug('getTrip', { tripId: params.tripId });
    return this.paced(ctx, async () => {
      try {
        const resp = await this.client.tripDetails.retrieve(encodeOneBusAwayId(params.tripId), {
          ...(params.serviceDate != null && { serviceDate: params.serviceDate }),
          includeSchedule: params.includeSchedule ?? true,
        });
        if (!resp?.data)
          throw notFound(
            `trip "${params.tripId}" not found.`,
            notFoundData(params.tripId, 'trip_not_found'),
          );
        const refs = resp.data.references;
        const entry = resp.data.entry;
        const tripRef = refs?.trips?.find((t) => t.id === params.tripId);
        const routeId = nonBlank(tripRef?.routeId);
        const routeRef = refs?.routes?.find((r) => r.id === routeId);
        const stopMap = new Map(refs?.stops?.map((s) => [s.id, s]));

        const status = entry.status;
        const activeTripId = status?.activeTripId || null;
        const schedule = entry.schedule?.stopTimes
          ? entry.schedule.stopTimes.map((st) => {
              const stop = stopMap.get(st.stopId ?? '');
              return {
                stopId: st.stopId ?? '',
                stopName: stop?.name ?? st.stopId ?? '',
                arrivalTime: st.arrivalTime ?? 0,
                departureTime: st.departureTime ?? 0,
                distanceAlongTripMeters: st.distanceAlongTrip ?? 0,
              };
            })
          : null;

        return {
          tripId: params.tripId,
          routeId,
          serviceDateMs: entry.serviceDate ?? null,
          timezone: agencyTimezone(refs, routeRef?.agencyId),
          routeShortName: firstNonEmpty(
            tripRef?.routeShortName,
            routeRef?.shortName,
            routeRef?.nullSafeShortName,
          ),
          tripHeadsign: tripRef?.tripHeadsign ?? '',
          blockId: tripRef?.blockId || null,
          status: {
            activeTripId,
            blockTripSequence: activeTripId ? (status?.blockTripSequence ?? null) : null,
            phase: status?.phase ?? 'unknown',
            predicted: status?.predicted ?? false,
            position:
              status?.position?.lat != null && status?.position?.lon != null
                ? { lat: status.position.lat, lon: status.position.lon }
                : null,
            scheduleDeviation: status?.scheduleDeviation ?? 0,
            nextStop: status?.nextStop ?? null,
            closestStop: status?.closestStop ?? null,
            vehicleId: status?.vehicleId ?? null,
            lastUpdateTime: status?.lastUpdateTime ?? 0,
          },
          schedule,
          situations: entry.situationIds ?? [],
        };
      } catch (err) {
        classifyError(err, 'trip', params.tripId, 'trip_not_found');
      }
    });
  }

  // ----- Vehicles -----

  getVehicles(
    params: { agencyId: string; routeId?: string },
    ctx: Context,
  ): Promise<{
    vehicles: VehicleEntry[];
    timezone: string;
    limitExceeded: boolean;
    omittedWithoutPosition: number;
    omittedWithoutPositionOnRoute?: number;
  }> {
    ctx.log.debug('getVehicles', { agencyId: params.agencyId });
    return this.paced(ctx, async () => {
      try {
        const resp = await this.client.vehiclesForAgency.list(encodeOneBusAwayId(params.agencyId));
        if (!resp?.data)
          throw notFound(
            `agency "${params.agencyId}" not found.`,
            notFoundData(params.agencyId, 'agency_not_found'),
          );
        const refs = resp.data.references;
        const tripMap = new Map(refs.trips.map((t) => [t.id, t]));
        const routeMap = new Map(refs.routes.map((r) => [r.id, r]));

        let omittedWithoutPosition = 0;
        let omittedWithoutPositionOnRoute = 0;
        let vehicles = resp.data.list.flatMap((v): VehicleEntry[] => {
          const tripId = v.tripStatus?.activeTripId || v.tripId || null;
          const tripRef = tripId ? tripMap.get(tripId) : undefined;
          const routeId = tripRef?.routeId ?? null;
          const location = v.location;
          if (location?.lat == null || location.lon == null) {
            omittedWithoutPosition++;
            if (params.routeId && routeId === params.routeId) omittedWithoutPositionOnRoute++;
            return [];
          }
          const routeRef = routeId ? routeMap.get(routeId) : null;

          return [
            {
              vehicleId: v.vehicleId,
              tripId,
              routeId,
              routeShortName:
                firstNonEmpty(routeRef?.shortName, routeRef?.nullSafeShortName) || null,
              tripHeadsign: tripRef?.tripHeadsign ?? null,
              position: { lat: location.lat, lon: location.lon },
              lastUpdateTime: v.lastUpdateTime,
              phase: v.tripStatus?.phase ?? 'unknown',
              scheduleDeviation: v.tripStatus?.scheduleDeviation ?? null,
              orientation: v.tripStatus?.orientation ?? null,
              nextStop: v.tripStatus?.nextStop ?? null,
              predicted: v.tripStatus?.predicted ?? false,
            },
          ];
        });

        // Client-side route filter
        if (params.routeId) {
          vehicles = vehicles.filter((v) => v.routeId === params.routeId);
        }

        return {
          vehicles,
          timezone: agencyTimezone(refs, params.agencyId),
          limitExceeded: resp.data.limitExceeded ?? false,
          omittedWithoutPosition,
          ...(params.routeId && { omittedWithoutPositionOnRoute }),
        };
      } catch (err) {
        classifyError(err, 'agency', params.agencyId, 'agency_not_found');
      }
    });
  }

  // ----- Schedules -----

  async getScheduleForStop(
    params: { stopId: string; date?: string } & StopSelectors,
    ctx: Context,
  ): Promise<StopScheduleResult> {
    ctx.log.debug('getScheduleForStop', { stopId: params.stopId });
    try {
      const resp = await this.reads.stopSchedule(ctx, encodeOneBusAwayId(params.stopId), {
        ...(params.date && { date: params.date }),
      });
      if (!resp?.data)
        throw notFound(
          `stop "${params.stopId}" not found.`,
          notFoundData(params.stopId, 'stop_not_found'),
        );
      const refs = resp.data.references;
      const routeMap = new Map(refs.routes.map((r) => [r.id, r]));
      const entry = resp.data.entry;
      const stopRef = refs.stops.find((s) => s.id === params.stopId);

      const routes: StopScheduleRoute[] = entry.stopRouteSchedules.map((srs) => {
        const routeRef = routeMap.get(srs.routeId);
        return {
          routeId: srs.routeId,
          routeShortName: firstNonEmpty(
            routeRef?.shortName,
            routeRef?.nullSafeShortName,
            srs.routeId,
          ),
          directions: srs.stopRouteDirectionSchedules.map((srds) => ({
            tripHeadsign: srds.tripHeadsign,
            departures: srds.scheduleStopTimes.map((sst) => ({
              scheduledDepartureTime: sst.departureTime,
              tripId: sst.tripId,
            })),
          })),
        };
      });

      const selectors: StopSelectors = {
        ...(params.routeId?.trim() && { routeId: params.routeId }),
        ...(params.departureFromMs !== undefined && { departureFromMs: params.departureFromMs }),
        ...(params.departureBeforeMs !== undefined && {
          departureBeforeMs: params.departureBeforeMs,
        }),
      };
      const hasSelection = Object.keys(selectors).length > 0;
      const countDepartures = (items: StopScheduleRoute[]) =>
        items.reduce(
          (sum, route) =>
            sum + route.directions.reduce((n, direction) => n + direction.departures.length, 0),
          0,
        );
      const selected = hasSelection
        ? routes
            .filter((route) => !selectors.routeId || route.routeId === selectors.routeId)
            .map((route) => ({
              ...route,
              directions: route.directions
                .map((direction) => ({
                  ...direction,
                  departures: direction.departures.filter(
                    (departure) =>
                      (selectors.departureFromMs === undefined ||
                        departure.scheduledDepartureTime >= selectors.departureFromMs) &&
                      (selectors.departureBeforeMs === undefined ||
                        departure.scheduledDepartureTime < selectors.departureBeforeMs),
                  ),
                }))
                .filter((direction) => direction.departures.length > 0),
            }))
            .filter((route) => route.directions.length > 0)
        : routes;
      return {
        stopId: params.stopId,
        stopName: stopRef?.name ?? params.stopId,
        serviceDateMs: entry.date,
        timezone: agencyTimezone(refs, stopAgencyId(params.stopId)),
        routes: selected,
        ...(hasSelection && {
          selection: {
            ...selectors,
            total: countDepartures(routes),
            returned: countDepartures(selected),
          },
        }),
      };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'stop', params.stopId, 'stop_not_found');
    }
  }

  async getScheduleForRoute(
    params: { routeId: string; date?: string } & TripSelectors,
    ctx: Context,
  ): Promise<RouteScheduleResult> {
    ctx.log.debug('getScheduleForRoute', { routeId: params.routeId });
    try {
      const resp = await this.reads.routeSchedule(ctx, encodeOneBusAwayId(params.routeId), {
        ...(params.date && { date: params.date }),
      });
      if (!resp?.data)
        throw notFound(
          `route "${params.routeId}" not found.`,
          notFoundData(params.routeId, 'route_not_found'),
        );
      const { entry, references: refs }: RouteScheduleData = resp.data;
      const routeRef = refs?.routes?.find((route) => route.id === entry.routeId);
      const trips = mapRouteTrips(resp.data);
      const routeShortName = firstNonEmpty(
        routeRef?.shortName,
        routeRef?.nullSafeShortName,
        entry.trips?.[0]?.routeShortName,
        entry.routeId,
      );
      const selectors = tripSelectors(params);
      const uncertainTripIds: string[] = [];
      const selected = selectors
        ? trips.filter((trip) => {
            if (matchesTrip(trip.tripId, trip.stops, selectors)) return true;
            if (
              selectors.tripId === undefined &&
              (trip.stopTimesUnavailable || trip.stops.some((stop) => stop.departureTime === null))
            )
              uncertainTripIds.push(trip.tripId);
            return false;
          })
        : trips;

      return {
        routeId: entry.routeId,
        routeShortName,
        serviceDateMs: entry.scheduleDate,
        timezone: agencyTimezone(refs, routeRef?.agencyId),
        trips: selected,
        ...(uncertainTripIds.length && { uncertainTripIds }),
        ...(selectors && {
          selection: { ...selectors, total: trips.length, returned: selected.length },
        }),
      };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'route', params.routeId, 'route_not_found');
    }
  }

  // ----- Alerts (situations) -----

  getAlert(situationId: string, ctx: Context): Promise<SituationDetail> {
    ctx.log.debug('getAlert', { situationId });
    return this.paced(ctx, async () => {
      try {
        // The SDK has no dedicated situation endpoint — call the REST API directly.
        // client.get() is public on the base APIClient class (core.d.ts line 105).
        const resp = await this.client.get<
          unknown,
          { data: { entry: RawSituation; references?: TimezoneReferences } }
        >(`/api/where/situation/${encodeOneBusAwayId(situationId)}.json`);

        if (!resp?.data)
          throw notFound(
            `situation "${situationId}" not found.`,
            notFoundData(situationId, 'situation_not_found'),
          );
        const entry = resp.data.entry;
        if (!entry)
          throw notFound(
            `situation "${situationId}" not found.`,
            notFoundData(situationId, 'situation_not_found'),
          );

        return toSituationDetail(entry, resp.data.references);
      } catch (err) {
        classifyError(err, 'situation', situationId, 'situation_not_found');
      }
    });
  }

  // ----- Block -----

  async getBlock(blockId: string, ctx: Context, params: TripSelectors = {}): Promise<BlockResult> {
    ctx.log.debug('getBlock', { blockId });
    try {
      const resp = await this.reads.block(ctx, encodeOneBusAwayId(blockId));
      // A missing block can also arrive as an entry without configurations.
      const entry = resp?.data?.entry;
      const [config, ...otherConfigurations] = entry?.configurations ?? [];
      if (!config) {
        throw notFound(`block "${blockId}" not found.`, notFoundData(blockId, 'block_not_found'));
      }

      const refs = resp.data.references;
      const trips = new Map(refs?.trips?.map((trip) => [trip.id, trip]));
      const routes = new Map(refs?.routes?.map((route) => [route.id, route]));
      const stopNames = new Map(refs?.stops?.map((stop) => [stop.id, nonBlank(stop.name)]));
      const toConfiguration = (configuration: typeof config): BlockConfiguration => ({
        activeServiceIds: [...configuration.activeServiceIds],
        inactiveServiceIds: [...(configuration.inactiveServiceIds ?? [])],
        trips: configuration.trips.map((t) => {
          const trip = trips.get(t.tripId);
          const routeId = nonBlank(trip?.routeId);
          const route = routeId === null ? undefined : routes.get(routeId);
          return {
            tripId: t.tripId,
            routeId,
            routeShortName:
              nonBlank(trip?.routeShortName) ??
              nonBlank(route?.shortName) ??
              nonBlank(route?.nullSafeShortName),
            tripHeadsign: nonBlank(trip?.tripHeadsign),
            distanceAlongBlock: t.distanceAlongBlock,
            accumulatedSlackTime: t.accumulatedSlackTime,
            blockStopTimes: t.blockStopTimes.map(({ stopTime }) => ({
              arrivalTime: stopTime.arrivalTime,
              departureTime: stopTime.departureTime,
              stopId: stopTime.stopId,
              stopName: stopNames.get(stopTime.stopId) ?? null,
              ...(stopTime.pickupType != null && { pickupType: stopTime.pickupType }),
              ...(stopTime.dropOffType != null && { dropOffType: stopTime.dropOffType }),
            })),
          };
        }),
      });
      const selectors = tripSelectors(params);
      const selectConfiguration = (configuration: BlockConfiguration) => {
        const selected = selectors
          ? {
              ...configuration,
              trips: configuration.trips.filter((trip) =>
                matchesTrip(trip.tripId, trip.blockStopTimes, selectors),
              ),
            }
          : configuration;
        return {
          configuration: selected,
          counts: { total: configuration.trips.length, returned: selected.trips.length },
        };
      };
      const first = selectConfiguration(toConfiguration(config));
      const alternatives = otherConfigurations.map((configuration) =>
        selectConfiguration(toConfiguration(configuration)),
      );
      const configurationCounts = [
        first.counts,
        ...alternatives.map((alternative) => alternative.counts),
      ];
      const selection = selectors
        ? {
            ...selectors,
            total: configurationCounts.reduce((sum, counts) => sum + counts.total, 0),
            returned: configurationCounts.reduce((sum, counts) => sum + counts.returned, 0),
            configurationCounts,
          }
        : undefined;
      return {
        blockId: entry.id,
        ...first.configuration,
        alternateConfigurations: alternatives.map((alternative) => alternative.configuration),
        ...(selection && { selection }),
      };
    } catch (err) {
      ctx.signal.throwIfAborted();
      classifyError(err, 'block', blockId, 'block_not_found');
    }
  }
}

// --- Init / accessor pattern ---

let _service: OneBusAwayService | undefined;

export function initOneBusAwayService(config: ServiceConfig): void {
  _service = new OneBusAwayService(config);
}

/**
 * Releases the service's pacer and clears the singleton, so `createApp`'s
 * `teardown` leaves no dispatch timer or queued waiter behind and a later
 * `initOneBusAwayService` starts from a clean queue.
 */
export function disposeOneBusAwayService(): void {
  _service?.dispose();
  _service = undefined;
}

export function getOneBusAwayService(): OneBusAwayService {
  if (!_service) {
    throw new Error('OneBusAwayService not initialized — call initOneBusAwayService() in setup()');
  }
  return _service;
}
