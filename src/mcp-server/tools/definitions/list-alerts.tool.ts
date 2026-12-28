/**
 * @fileoverview Browse one agency's GTFS Realtime alert snapshot.
 * @module mcp-server/tools/definitions/list-alerts.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline as inline } from '@cyanheads/mcp-ts-core/utils';
import { heading, noticeTrailer, orNone, urlOrNone } from '@/mcp-server/tools/format-helpers.js';
import { pageById } from '@/mcp-server/tools/page-by-id.js';
import { applyReadLimit, readCaps, readLimit } from '@/mcp-server/tools/read-limits.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

const windows = z.array(
  z
    .object({
      from: z
        .number()
        .optional()
        .describe('Inclusive start in Unix milliseconds, omitted for open start.'),
      to: z
        .number()
        .optional()
        .describe('Exclusive end in Unix milliseconds, omitted for open end.'),
    })
    .describe('One half-open period.'),
);

function renderWindows(periods: z.output<typeof windows>): string {
  if (!periods.length) return 'none';
  return periods.map(({ from, to }) => `[${from ?? 'open start'}, ${to ?? 'open end'})`).join(', ');
}

/** Discover alerts without requiring a stop arrival or a REST situation ID. */
export const listAlerts = tool('onebusaway_list_alerts', {
  title: 'List Service Alerts',
  description:
    'Browse one agency’s GTFS Realtime alerts in ID order, including future alerts. Filters require explicit IDs on the same selector under OneBusAway’s export convention. Broader alerts, other feeds and different ID conventions can hide matches. Omit filters to check the whole feed. Use nextOffset to continue. Feed IDs work with onebusaway_get_alert only where shared with REST.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  input: z.object({
    agencyId: oneBusAwayIdSchema.describe(
      'Feed agency ID from onebusaway_list_agencies, e.g. "1".',
    ),
    routeId: z
      .string()
      .optional()
      .describe(
        'Exact agency-prefixed route ID, e.g. "40_102734". Requires a selector agency. Omit or leave blank for all routes.',
      ),
    stopId: z
      .string()
      .optional()
      .describe(
        'Exact stop ID prefixed by the feed agency, e.g. "1_68001". Omit or leave blank for all stops.',
      ),
    limit: readLimit(
      z.number().positive(),
      readCaps.alerts,
      100,
      `Maximum alerts per page. Positive integer, default 100, applied cap ${readCaps.alerts}.`,
      true,
    ),
    offset: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .describe('Matching alerts to skip. Use nextOffset with the same filters.'),
  }),
  output: z.object({
    currentTime: z
      .number()
      .nullable()
      .describe('Feed timestamp in Unix milliseconds, or null when absent.'),
    timezone: z.string().describe('UTC because the feed supplies no agency timezone.'),
    total: z.number().describe('Alert matches before paging.'),
    nextOffset: z.number().optional().describe('Start of the next page, omitted on the last page.'),
    alerts: z
      .array(
        z
          .object({
            id: z
              .string()
              .describe('Feed entity ID as published. May differ from a REST situation ID.'),
            summary: z.string().nullable().describe('Alert header, or null when absent.'),
            url: z.string().nullable().describe('More information, or null when absent.'),
            active: z
              .boolean()
              .nullable()
              .describe(
                'In an impact window at feed time, otherwise based on legacy windows when no modern periods exist. True when unrestricted. Null for display-only periods or missing time with bounded periods.',
              ),
            activeWindows: windows.describe(
              'Legacy active periods. These do not independently confirm service impact.',
            ),
            communicationWindows: windows.describe('Display periods for rider information.'),
            impactWindows: windows.describe('Periods of service impact.'),
            affects: z
              .array(
                z
                  .object({
                    agencyId: z.string().optional().describe('Agency specified by this selector.'),
                    localRouteId: z.string().optional().describe('Route ID as published.'),
                    routeId: z
                      .string()
                      .optional()
                      .describe('Local route qualified with the selector agency when available.'),
                    routeType: z.number().optional().describe('GTFS route type when supplied.'),
                    directionId: z
                      .number()
                      .optional()
                      .describe('GTFS direction when supplied, including zero.'),
                    tripId: z.string().optional().describe('Local trip ID as published.'),
                    localStopId: z.string().optional().describe('Stop ID as published.'),
                    stopId: z
                      .string()
                      .optional()
                      .describe('Local stop qualified with the feed agency.'),
                  })
                  .describe('One selector. All supplied fields apply together.'),
              )
              .describe('Separate affected entities as published.'),
          })
          .describe('An alert in this agency feed.'),
      )
      .describe('Matching alerts on this page.'),
  }),
  errors: [
    {
      reason: 'alert_feed_unsupported',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'This agency endpoint is missing or does not provide a full snapshot.',
      recovery:
        'Verify the agency with onebusaway_list_agencies. Try onebusaway_get_stop_context for stop and arrival alerts.',
      retryable: false,
      thrownBy: 'service',
    },
    {
      reason: 'alert_feed_malformed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The export is not a valid GTFS Realtime alert snapshot.',
      recovery:
        'Check the instance’s GTFS Realtime export or try onebusaway_get_stop_context for alerts.',
      retryable: false,
      thrownBy: 'service',
    },
    {
      reason: 'alert_feed_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The export request failed or access was denied.',
      recovery: 'Check the configured instance and API key. Retry transient failures later.',
      retryable: true,
      thrownBy: 'service',
    },
    {
      reason: 'rate_limited',
      code: JsonRpcErrorCode.RateLimited,
      when: 'No request slot opened within the queue wait cap or OneBusAway rate-limited the request.',
      recovery: 'Wait the seconds given in data.retryAfter before retrying.',
      retryable: true,
      thrownBy: 'service',
    },
  ],
  enrichment: {
    agencyId: z.string().describe('Agency feed queried.'),
    count: z.number().describe('Alerts on this page.'),
    notice: z.string().optional().describe('Applied cap, empty result or paging guidance.'),
  },
  enrichmentTrailer: noticeTrailer,
  async handler(input, ctx) {
    const notices: string[] = [];
    const limit = applyReadLimit('limit', input.limit, readCaps.alerts, ctx, notices);
    const { agencyId, offset } = input;
    const routeId = input.routeId?.trim() ? input.routeId : undefined;
    const stopId = input.stopId?.trim() ? input.stopId : undefined;
    const { alerts, currentTime, timezone } = await getOneBusAwayService().listAlerts(
      agencyId,
      ctx,
    );
    const matches =
      routeId || stopId
        ? alerts.filter(({ affects }) =>
            affects.some(
              (entity) =>
                (!routeId || routeId === entity.routeId) && (!stopId || stopId === entity.stopId),
            ),
          )
        : alerts;
    const { rows, total, nextOffset } = pageById(matches, (alert) => alert.id, offset, limit);
    if (!alerts.length)
      notices.push(
        'The feed contains no alerts. Verify the agency ID with onebusaway_list_agencies.',
      );
    else if (!total)
      notices.push(
        'No matching selectors. Omit filters to check broader alerts and other ID conventions.',
      );
    else if (!rows.length) notices.push('This page is past the last match. Restart at offset 0.');
    else if (nextOffset !== undefined)
      notices.push(`Continue with offset=${nextOffset} and the same filters.`);
    ctx.enrich({ agencyId, count: rows.length });
    if (notices.length) ctx.enrich.notice(notices.join(' '));
    ctx.log.info('listAlerts completed', { agencyId, count: rows.length, total });
    return {
      alerts: rows,
      currentTime,
      timezone,
      total,
      ...(nextOffset !== undefined && { nextOffset }),
    };
  },
  format: (result) => {
    const lines = [
      `**Feed time (Unix ms):** ${result.currentTime ?? 'unknown'} | **Timezone:** ${inline(result.timezone)}`,
      `**Total matches:** ${result.total}`,
    ];
    if (result.nextOffset !== undefined) lines.push(`**nextOffset:** ${result.nextOffset}`);
    if (!result.alerts.length) lines.push('No alerts on this page.');
    for (const alert of result.alerts) {
      lines.push(
        '',
        heading('##', alert.id),
        `**Summary:** ${orNone(alert.summary)}`,
        `**More info:** ${urlOrNone(alert.url)}`,
        `**Active at feed time:** ${alert.active ?? 'unknown'}`,
        `**Legacy active periods (Unix ms):** ${renderWindows(alert.activeWindows)}`,
        `**Communication periods (Unix ms):** ${renderWindows(alert.communicationWindows)}`,
        `**Impact periods (Unix ms):** ${renderWindows(alert.impactWindows)}`,
        alert.affects.length ? '**Affected selectors:**' : '**Affected selectors:** none',
      );
      for (const a of alert.affects) {
        lines.push(
          `- agency:${orNone(a.agencyId)} route:${orNone(a.routeId)} local route:${orNone(a.localRouteId)} type:${orNone(a.routeType)} direction:${orNone(a.directionId)} trip:${orNone(a.tripId)} stop:${orNone(a.stopId)} local stop:${orNone(a.localStopId)}`,
        );
      }
    }
    return [{ type: 'text', text: lines.join('\n') }];
  },
});
