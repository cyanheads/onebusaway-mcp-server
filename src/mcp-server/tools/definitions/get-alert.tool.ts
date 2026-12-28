/**
 * @fileoverview Fetch full detail for a service alert by situation ID.
 * @module mcp-server/tools/definitions/get-alert.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { alertDetailShape, renderAlertDetail } from '@/mcp-server/tools/alert-shared.js';
import { oneBusAwayIdSchema } from '@/services/onebusaway/identifier.js';
import { getOneBusAwayService } from '@/services/onebusaway/onebusaway-service.js';

export const getAlert = tool('onebusaway_get_alert', {
  title: 'Get Service Alert Detail',
  description:
    'Fetch full detail for a service alert (situation) by ID. Returns the summary, description, reason, affected stops, routes and directions, consequences and active time windows. Find IDs in the notice, arrivals[].situationIds or situations[].id from onebusaway_get_arrivals. IDs from onebusaway_list_alerts work when the feed and REST API share IDs.',
  annotations: { readOnlyHint: true },
  input: z.object({
    situationId: oneBusAwayIdSchema.describe(
      'Situation ID from an unresolved alert notice, situations[].id, arrivals[].situationIds[] or a matching onebusaway_list_alerts feed.',
    ),
  }),
  output: z.object(alertDetailShape),
  errors: [
    {
      reason: 'situation_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'Situation ID does not exist on this instance.',
      recovery:
        'Feed IDs can differ. Check the alert ID against notice, situations[].id and arrivals[].situationIds in onebusaway_get_arrivals.',
      thrownBy: 'service',
    },
    {
      reason: 'rate_limited',
      code: JsonRpcErrorCode.RateLimited,
      retryable: true,
      when: 'No upstream request slot opened within the queue wait cap, or OneBusAway returned a rate limit response.',
      recovery:
        'Wait the seconds given in data.retryAfter, then retry — one API key is shared across all callers, so requests queue against a global budget rather than failing per caller.',
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    const alert = await getOneBusAwayService().getAlert(input.situationId, ctx);
    ctx.log.info('getAlert completed', { situationId: input.situationId });
    return alert;
  },

  format: (result) => [{ type: 'text', text: renderAlertDetail(result, '##').join('\n') }],
});
