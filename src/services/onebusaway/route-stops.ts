/**
 * @fileoverview Decode stops-for-route groupings and resolve stop references within one response.
 * @module services/onebusaway/route-stops
 */

import { z } from '@cyanheads/mcp-ts-core';
import { serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';

const group = z.object({
  id: z.union([z.string(), z.number()]).nullish(),
  name: z.object({ name: z.string().nullish(), names: z.array(z.string()).nullish() }).nullish(),
  stopIds: z.array(z.string()).nullish(),
});

// The SDK describes a flat stop group. Puget Sound wraps groups in a typed collection.
const stopsForRoute = z.object({
  entry: z.object({
    routeId: z.string().nullish(),
    stopIds: z.array(z.string()).nullish(),
    stopGroupings: z
      .array(
        group.extend({
          type: z.string().nullish(),
          ordered: z.boolean().nullish(),
          stopGroups: z.array(group).nullish(),
        }),
      )
      .nullish(),
  }),
  references: z
    .object({
      stops: z
        .array(
          z.object({
            id: z.string(),
            code: z.string().nullish(),
            name: z.string().nullish(),
            lat: z.number().nullish(),
            lon: z.number().nullish(),
            direction: z.string().nullish(),
            wheelchairBoarding: z.union([z.string(), z.number()]).nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});

/** Resolve only IDs the route lists, preserving repeated visits to the same stop. */
export function mapRouteStops(data: unknown, routeId: string) {
  const result = stopsForRoute.safeParse(data);
  if (
    !result.success ||
    (result.data.entry.routeId != null && result.data.entry.routeId !== routeId)
  )
    throw serviceUnavailable('OneBusAway returned invalid stop data for the requested route.');
  const { entry, references } = result.data;
  if (!entry.stopIds && !entry.stopGroupings)
    throw serviceUnavailable('OneBusAway returned no stop inventory for the requested route.');
  const stops = new Map(references?.stops?.map((stop) => [stop.id, stop]));
  const grouped = new Set<string>();
  const missing = new Set<string>();
  function resolve(id: string) {
    const ref = stops.get(id);
    if (!ref) missing.add(id);
    return {
      id,
      code: ref?.code ?? null,
      name: ref?.name ?? null,
      lat: ref?.lat ?? null,
      lon: ref?.lon ?? null,
      direction: ref?.direction ?? null,
      wheelchairBoarding: ref?.wheelchairBoarding?.toString() ?? null,
    };
  }
  const stopGroupings = (entry.stopGroupings ?? []).map((grouping) => ({
    type: grouping.type ?? null,
    ordered: grouping.ordered ?? null,
    stopGroups: (grouping.stopGroups ?? (grouping.stopIds ? [grouping] : [])).map((item) => {
      const id = item.id?.toString() ?? null;
      const names = item.name?.names ?? [];
      const primary = item.name?.name;
      return {
        id,
        directionId: grouping.type === 'direction' ? id : null,
        names: primary && !names.includes(primary) ? [primary, ...names] : names,
        stops: (item.stopIds ?? []).map((stopId) => {
          grouped.add(stopId);
          return resolve(stopId);
        }),
      };
    }),
  }));
  const ungroupedStops = (entry.stopIds ?? []).filter((id) => !grouped.has(id)).map(resolve);
  return { stopGroupings, ungroupedStops, missingCount: missing.size };
}
