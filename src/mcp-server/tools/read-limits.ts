/**
 * @fileoverview Read limit schemas, applied values, and clamp reporting.
 * @module mcp-server/tools/read-limits
 */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';

export const readCaps = {
  stops: 3500,
  routes: 6000,
  nearbyStops: 250,
  nearbyRoutes: 50,
  agencyRoutes: 4000,
  alerts: 500,
  vehicles: 2500,
  radius: 1600,
  minutesBefore: 60,
  minutesAfter: 240,
} as const;

const clamps = createCounter(
  'onebusaway.input.clamped',
  'Read inputs reduced to their caps',
  '{inputs}',
);
const strictFields = new WeakMap<z.ZodType, z.ZodType>();

/** Advertise a hard maximum in strict mode and the applied limit in either mode. */
export function readLimit(
  schema: z.ZodNumber,
  cap: number,
  fallback: number,
  description: string,
  integer = false,
) {
  function describe(number: z.ZodNumber) {
    const field = integer ? number.refine(Number.isInteger, 'Expected an integer') : number;
    const described = field.default(fallback).describe(description);
    return integer ? described.meta({ type: 'integer' }) : described;
  }
  const field = describe(schema);
  strictFields.set(field, describe(schema.max(cap)));
  return field;
}

/** Select the strict input before registration, after the framework loads the environment. */
export function enforceReadLimits(definition: { input: z.ZodObject }): void {
  const input = definition.input;
  const overrides: z.ZodRawShape = Object.fromEntries(
    Object.entries(input.shape).flatMap(([key, field]) => {
      const strict = strictFields.get(field);
      return strict ? [[key, strict]] : [];
    }),
  );
  definition.input = input.extend(overrides);
}

/** OneBusAway's search actions bind maxCount to a Java int. */
export const maxSearchPrefix = 2_147_483_647;

/** The provider can report overflow even on a short or empty page. */
export const searchTruncation = {
  truncated: z.boolean().optional().describe('True when OneBusAway reports a truncated list.'),
  shown: z.number().optional().describe('Number of results returned on the truncated page.'),
  cap: z.number().optional().describe('The maxCount limit applied to truncated results.'),
};

/** Keep the applied cap in text even when guidance replaces the default notice. */
export function reportTruncation(
  ctx: Pick<Context, 'enrich'>,
  shown: number,
  cap: number,
  notices: string[],
): void {
  notices.push(`Showing ${shown} with maxCount ${cap}.`);
  ctx.enrich.truncated({ shown, cap, guidance: notices.join(' ') });
}

/** A filtered prefix can overflow without adding any visible rows. */
export function truncatedSearchAdvice(
  offset: number,
  shown: number,
  applied: number,
  ceiling: number,
): string {
  if (shown > 0) return `Results truncated. Continue with offset=${offset + shown}.`;
  const available = Math.min(ceiling, maxSearchPrefix - offset);
  return applied < available
    ? `Results truncated with no new matches. Raise maxCount at this offset up to ${available} or refine the query.`
    : 'Results truncated with no new matches. Refine the query and start at offset 0.';
}

/** Location searches can shuffle candidates before cutting the result. */
export function locationOverflowAdvice(applied: number, ceiling: number): string {
  return applied < ceiling
    ? `Results truncated. Raise maxCount up to ${ceiling}. Repeated searches may return different rows.`
    : 'Results truncated. Split the area into smaller searches. Repeated searches may return different rows.';
}

/** Return an applied value and collect a caller-visible notice for each reduction. */
export function applyReadLimit(
  field: 'maxCount' | 'limit' | 'radius' | 'minutesBefore' | 'minutesAfter',
  requested: number,
  cap: number,
  ctx: Pick<Context, 'log'>,
  notices: string[],
): number {
  if (requested <= cap) return requested;

  ctx.log.warning('Read input clamped', { field, requested, applied: cap });
  clamps.add(1, { 'onebusaway.input.field': field });
  notices.push(`${field} was reduced from ${requested} to ${cap}.`);
  return cap;
}
