/**
 * @fileoverview Keep actionable OneBusAway field errors without exposing SDK diagnostics.
 * @module services/onebusaway/invalid-upstream-request
 */

import { z } from '@cyanheads/mcp-ts-core';
import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';

const badRequest = z.object({
  fieldErrors: z.record(z.string(), z.array(z.string())),
});

/** Both field names and explanations can echo request parameters. */
export function invalidUpstreamRequest(body: unknown, apiKey: string): McpError {
  const parsed = badRequest.safeParse(body);
  const fields = new Map<string, string[]>();
  if (parsed.success) {
    // Query serializers differ on spaces and the case of percent escapes.
    const blocked = new Set(['key=']);
    if (apiKey) {
      blocked.add(apiKey.toLowerCase());
      blocked.add(encodeURIComponent(apiKey).toLowerCase());
      blocked.add(
        new URLSearchParams({ key: apiKey }).toString().slice('key='.length).toLowerCase(),
      );
    }
    const safe = (text: string) => {
      const normalized = text.trim().toLowerCase();
      if (!normalized) return false;
      for (const value of blocked) if (normalized.includes(value)) return false;
      return true;
    };
    for (const [field, messages] of Object.entries(parsed.data.fieldErrors)) {
      if (!safe(field)) continue;
      const reasons = messages.filter(safe);
      if (reasons.length) fields.set(field, reasons);
    }
  }
  const detail = fields.size ? ` fieldErrors: ${JSON.stringify(Object.fromEntries(fields))}` : '';
  return validationError(`OneBusAway rejected the request as invalid (400).${detail}`, {
    retryable: false,
    recovery: {
      hint: fields.size
        ? 'Correct the input named in the field errors and call again — the same request is rejected every time.'
        : 'Check the supplied inputs and correct the request before retrying.',
    },
  });
}
