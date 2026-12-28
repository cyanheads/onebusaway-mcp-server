/**
 * @fileoverview Serve recorded API bodies to the real SDK over loopback.
 * @module tests/fixtures/onebusaway-replay
 */
import { createServer } from 'node:http';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import {
  disposeOneBusAwayService,
  initOneBusAwayService,
} from '@/services/onebusaway/onebusaway-service.js';

/** Register per-suite hooks and collect each test's requests in dispatch order. */
export function replayOneBusAway(body: (url: URL) => unknown) {
  const requests: URLSearchParams[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    requests.push(url.searchParams);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body(url)));
  });
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  beforeEach(() => {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Missing test server port');
    initOneBusAwayService({
      baseUrl: `http://127.0.0.1:${addr.port}`,
      apiKey: 'TEST',
      rateLimitRequests: 50,
      rateLimitWindowMs: 1000,
      rateLimitMaxWaitMs: 100,
    });
    requests.length = 0;
  });
  afterEach(() => disposeOneBusAwayService());
  return requests;
}
