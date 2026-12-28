/**
 * @fileoverview CPU growth for route-name folding, independent of API latency.
 * @module tests/tools/fold-route-name.test
 */
import { threadCpuUsage } from 'node:process';
import { describe, expect, it } from 'vitest';
import { foldRouteName } from '@/mcp-server/tools/fold-route-name.js';

describe('foldRouteName', () => {
  it.each([
    ['accent marks', (size: number) => '\u0315\u0300'.repeat(size / 2)],
    ['terminal line break', (size: number) => `${'1'.repeat(size - 2)}\nx`],
    ['repeated line breaks', (size: number) => ' \r\n'.repeat(Math.ceil(size / 3)).slice(0, size)],
  ])(
    'bounds route search CPU as %s input grows',
    (_shape, makeInput) => {
      function cpuMicrosPerFold(input: string) {
        const calls = Math.max(3, Math.ceil(150_000 / input.length));
        const start = threadCpuUsage();
        for (let call = 0; call < calls; call++) foldRouteName(input);
        const { user, system } = threadCpuUsage(start);
        return (user + system) / calls;
      }

      const baseline = makeInput(5_000);
      cpuMicrosPerFold(baseline);
      for (let size = 10_000; size <= 320_000; size *= 2) {
        const input = makeInput(size);
        const pairs = Array.from({ length: 5 }, () => {
          const small = cpuMicrosPerFold(baseline);
          const large = cpuMicrosPerFold(input);
          return { large, ratio: large / small };
        });
        expect(Math.min(...pairs.map(({ large }) => large))).toBeLessThan(100_000);
        expect(Math.min(...pairs.map(({ ratio }) => ratio))).toBeLessThan(4 * (size / 5_000));
      }
    },
    0,
  );
});
