/**
 * @fileoverview Served-route summaries and text rendering for complete stop metadata.
 * @module mcp-server/tools/stop-shared
 */

import { z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { coords, EMPTY, heading, listOrNone, orNone } from '@/mcp-server/tools/format-helpers.js';
import type { Stop } from '@/services/onebusaway/types.js';

/** Route metadata available in the stop response's references. */
export const stopRoutesSchema = z
  .array(
    z
      .object({
        id: z.string().describe('Agency-prefixed route ID.'),
        shortName: z.string().describe('Route number or short name.'),
        agencyId: z.string().describe('ID of the route’s agency.'),
      })
      .describe('A reference-backed route summary.'),
  )
  .describe('Available route summaries in the order of routeIds. An ID can lack a summary.');

/** Render every complete-stop field, including IDs without reference metadata. */
export function renderStop(stop: Stop): string[] {
  return [
    heading('##', stop.name),
    `**ID:** ${inline(stop.id)} | **Code:** ${orNone(stop.code)}`,
    `**Direction:** ${orNone(stop.direction)}`,
    `**Coordinates:** ${coords(stop.lat, stop.lon)}`,
    `**Routes:** ${listOrNone(stop.routeIds)}`,
    `**Route details:** ${listOrNone(
      stop.routes.map(
        (route) =>
          `${route.shortName || EMPTY} (ID: ${route.id}, agency: ${route.agencyId || EMPTY})`,
      ),
      '; ',
    )}`,
    `**Wheelchair:** ${stop.wheelchairBoarding}`,
  ];
}
