/**
 * @fileoverview Domain types for the OneBusAway service layer.
 * @module services/onebusaway/types
 */

// --- Shared sub-types ---

export interface Position {
  lat: number;
  lon: number;
}

export interface WheelchairBoarding {
  value: 'ACCESSIBLE' | 'NOT_ACCESSIBLE' | 'UNKNOWN';
}

// --- Agency ---

export interface Agency {
  coverageCenter: Position;
  coverageSpan: { latSpan: number; lonSpan: number };
  id: string;
  name: string;
  phone: string | null;
  timezone: string;
  url: string;
}

// --- Stop ---

/** Reference-backed route metadata for a stop. */
export interface StopRoute {
  agencyId: string;
  id: string;
  shortName: string;
}

export interface Stop {
  code: string;
  direction: string;
  id: string;
  lat: number;
  lon: number;
  name: string;
  routeIds: string[];
  routes: StopRoute[];
  wheelchairBoarding: 'ACCESSIBLE' | 'NOT_ACCESSIBLE' | 'UNKNOWN';
}

// --- Route ---

export interface Route {
  agencyId: string;
  agencyName: string;
  color: string | null;
  description: string;
  id: string;
  longName: string;
  shortName: string;
  type: number;
  url: string | null;
}

// --- Situation (service alert) ---

export interface Situation {
  description: string | null;
  id: string;
  summary: string;
  timezone: string;
}

// --- Situation detail (full alert) ---

export interface SituationAffect {
  agencyId?: string;
  directionId?: string;
  routeId?: string;
  stopId?: string;
  tripId?: string;
}

export interface SituationActiveWindow {
  from?: number;
  to?: number;
}

export interface SituationConsequence {
  condition?: string;
  diversionStopIds?: string[];
}

export interface SituationDetail {
  activeWindows: SituationActiveWindow[];
  affects: SituationAffect[];
  consequenceMessage: string | null;
  consequences: SituationConsequence[];
  description: string | null;
  id: string;
  reason: string | null;
  severity: string | null;
  summary: string;
  timezone: string;
  url: string | null;
}

// --- Block schedule ---

export interface BlockStopTime {
  arrivalTime: number;
  departureTime: number;
  dropOffType?: number;
  pickupType?: number;
  stopId: string;
  stopName: string | null;
}

export interface BlockTrip {
  accumulatedSlackTime: number;
  blockStopTimes: BlockStopTime[];
  distanceAlongBlock: number;
  routeId: string | null;
  routeShortName: string | null;
  tripHeadsign: string | null;
  tripId: string;
}

export interface BlockConfiguration {
  activeServiceIds: string[];
  inactiveServiceIds: string[];
  trips: BlockTrip[];
}

export interface BlockResult extends BlockConfiguration {
  alternateConfigurations: BlockConfiguration[];
  blockId: string;
  selection?: TripSelection & { configurationCounts: SelectionCounts[] };
}

/** Local selectors over GTFS departure seconds; exact trip and bounds are exclusive. */
export interface TripSelectors {
  departureBeforeSec?: number;
  departureFromSec?: number;
  tripId?: string;
}

/** Local selectors over stop departure epoch milliseconds. */
export interface StopSelectors {
  departureBeforeMs?: number;
  departureFromMs?: number;
  routeId?: string;
}

export interface SelectionCounts {
  returned: number;
  total: number;
}

export type TripSelection = TripSelectors & SelectionCounts;
export type StopSelection = StopSelectors & SelectionCounts;

// --- Arrivals ---

export interface ArrivalEntry {
  arrivalEnabled: boolean | null;
  departureEnabled: boolean | null;
  lastKnownLocation: Position | null;
  lastLocationUpdateTime: number | null;
  predicted: boolean;
  predictedArrivalTime: number | null;
  predictedDepartureTime: number | null;
  routeId: string;
  routeShortName: string;
  scheduleDeviation: number | null;
  scheduledArrivalTime: number;
  scheduledDepartureTime: number | null;
  serviceDateMs: number | null;
  situationIds: string[];
  status: string | null;
  stopSequence: number | null;
  stopsAway: number | null;
  tripHeadsign: string;
  tripId: string;
  vehicleId: string | null;
  vehiclePosition: Position | null;
}

export interface ArrivalsResult {
  arrivals: ArrivalEntry[];
  currentTime: number;
  situations: Situation[];
  stopId: string;
  stopName: string;
  timezone: string;
  unresolvedSituationIds: string[];
}

// --- Stop context ---

/** Stop details as an arrivals response's references carry them — without the served-route list. */
export type StopSummary = Omit<Stop, 'routeIds' | 'routes'>;

export interface StopContextResult {
  alerts: SituationDetail[];
  arrivals: ArrivalEntry[];
  currentTime: number;
  stop: StopSummary | null;
  timezone: string;
  /** Situation IDs the response referenced but left out of `references.situations`. */
  unresolvedSituationIds: string[];
}

// --- Trip ---

export interface TripScheduleStop {
  arrivalTime: number;
  departureTime: number;
  distanceAlongTripMeters: number;
  stopId: string;
  stopName: string;
}

export interface TripStatus {
  activeTripId: string | null;
  blockTripSequence: number | null;
  closestStop: string | null;
  lastKnownLocation: Position | null;
  lastLocationUpdateTime: number | null;
  lastUpdateTime: number | null;
  nextStop: string | null;
  phase: string;
  position: Position | null;
  predicted: boolean;
  scheduleDeviation: number | null;
  status: string | null;
  vehicleId: string | null;
}

export interface TripResult {
  blockId: string | null;
  currentTime: number | null;
  routeId: string | null;
  routeShortName: string;
  schedule: TripScheduleStop[] | null;
  serviceDateMs: number | null;
  situations: string[];
  status: TripStatus;
  timezone: string;
  tripHeadsign: string;
  tripId: string;
}

// --- Vehicles ---

export interface VehicleEntry {
  lastLocationUpdateTime: number | null;
  lastUpdateTime: number;
  nextStop: string | null;
  orientation: number | null;
  phase: string;
  position: Position;
  predicted: boolean;
  routeId: string | null;
  routeShortName: string | null;
  scheduleDeviation: number | null;
  serviceDateMs: number | null;
  status: string | null;
  tripHeadsign: string | null;
  tripId: string | null;
  vehicleId: string;
}

// --- Schedule for stop ---

export interface StopScheduleDeparture {
  scheduledDepartureTime: number;
  tripId: string;
}

export interface StopScheduleDirection {
  departures: StopScheduleDeparture[];
  tripHeadsign: string;
}

export interface StopScheduleRoute {
  directions: StopScheduleDirection[];
  routeId: string;
  routeShortName: string;
}

export interface StopScheduleResult {
  routes: StopScheduleRoute[];
  selection?: StopSelection;
  serviceDateMs: number;
  stopId: string;
  stopName: string;
  timezone: string;
}

// --- Schedule for route ---

export interface RouteScheduleStopTime {
  arrivalTime: number | null;
  departureTime: number | null;
  stopId: string;
  stopName: string;
}

export interface RouteScheduleTrip {
  directionId: string | null;
  serviceId: string;
  stops: RouteScheduleStopTime[];
  /** A missing upstream sequence is distinct from an explicitly empty one. */
  stopTimesUnavailable?: true;
  tripHeadsign: string;
  tripId: string;
}

export interface RouteScheduleResult {
  /** Alternatives when a requested direction is absent from a nonempty timetable. */
  availableDirectionIds?: string[];
  routeId: string;
  routeShortName: string;
  selection?: TripSelection & { directionId?: string };
  serviceDateMs: number;
  timezone: string;
  trips: RouteScheduleTrip[];
  /** Unmatched trips whose missing departures prevent a definitive window check. */
  uncertainTripIds?: string[];
}
