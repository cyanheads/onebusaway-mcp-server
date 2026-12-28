/**
 * @fileoverview Binary agency alert export outside the JSON REST API.
 * @module services/onebusaway/alert-feed
 */

import { McpError, rateLimited, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { decodeAlertFeed } from './decode-alert-feed.js';
import { encodeOneBusAwayId } from './identifier.js';

/** One attempt per pacer slot. Keep credentials out of redirects, error bodies and causes. */
export async function fetchAlertFeed(
  baseUrl: string,
  apiKey: string,
  agencyId: string,
  signal: AbortSignal,
) {
  const id = encodeOneBusAwayId(agencyId);
  let bytes: ArrayBuffer;
  try {
    const url = new URL(baseUrl);
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    url.pathname += `api/gtfs_realtime/alerts-for-agency/${id}.pb`;
    url.searchParams.set('key', apiKey);
    const response = await fetch(url, {
      // A queued call may already have waited 45s of a 60s client deadline.
      signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]),
      redirect: 'error',
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (response.status === 429) {
        throw rateLimited('OneBusAway rate limit reached.', { reason: 'rate_limited' });
      }
      const unsupported = [404, 405, 410, 501].includes(response.status);
      throw serviceUnavailable(`OneBusAway alert export returned HTTP ${response.status}.`, {
        reason: unsupported ? 'alert_feed_unsupported' : 'alert_feed_unavailable',
        retryable: !unsupported && (response.status >= 500 || response.status === 408),
      });
    }
    bytes = await response.arrayBuffer();
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof McpError) throw error;
    throw serviceUnavailable('Cannot read the OneBusAway alert export.', {
      reason: 'alert_feed_unavailable',
    });
  }
  signal.throwIfAborted();
  return decodeAlertFeed(new Uint8Array(bytes), agencyId);
}
