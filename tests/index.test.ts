/**
 * @fileoverview Exercise server setup without starting a transport.
 * @module tests/index.test
 */

import { afterEach, expect, it, vi } from 'vitest';

const boot = vi.hoisted(() => vi.fn<(options: { setup(): void; teardown(): void }) => void>());

vi.mock('@cyanheads/mcp-ts-core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@cyanheads/mcp-ts-core')>()),
  createApp: boot,
}));

await import('@/index.js');

const [options] = boot.mock.calls[0]!;

afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  ['true', undefined],
  ['false', 'false'],
  ['app:*', 'app:*'],
  [undefined, undefined],
] as const)('suppresses only SDK diagnostics for DEBUG=%s', (value, expected) => {
  vi.stubEnv('DEBUG', value);
  vi.stubEnv('MCP_LOG_LEVEL', 'debug');
  options.setup();
  try {
    expect(process.env.DEBUG).toBe(expected);
    expect(process.env.MCP_LOG_LEVEL).toBe('debug');
  } finally {
    options.teardown();
  }
});
