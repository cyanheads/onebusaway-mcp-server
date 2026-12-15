/**
 * @fileoverview Shared content[] rendering helpers for tool `format()` functions,
 *   enforcing content/structuredContent parity: exact numeric rendering (never lossy
 *   `toFixed`/`Math.round`) and explicit null/empty state so a client reading only
 *   `content[]` sees every value a `structuredContent` client sees — including the
 *   difference between an absent field and a zero/empty one.
 * @module mcp-server/tools/format-helpers
 */

import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';

/**
 * Placeholder rendered for a null, undefined, or empty value. Matches the
 * codebase's existing `join(', ') || 'none'` convention (e.g. get-block's
 * `activeServiceIds`).
 */
export const EMPTY = 'none';

/** A heading ends at its first line break. Keep multiline titles in a paragraph. */
export function heading(marker: string, title: string): string {
  const text = escapeMarkdownInline(title);
  return title.includes('\n') || title.includes('\r') ? `\n${text}\n` : `${marker} ${text}`;
}

/** Full URLs stay available as link destinations. Non-web targets remain literal. */
export function urlOrNone(url: string | null): string {
  return url ? markdownLink('Open', url) : EMPTY;
}

/** Notices contain raw input and provider IDs. Encode only the Markdown trailer. */
export const noticeTrailer = {
  notice: {
    render: (value: string) => `> ${escapeMarkdownInline(value).replaceAll('\n', '\n> ')}`,
  },
};

/** Render an epoch using the result's validated zone, including its unambiguous label. */
export function formatEpoch(
  ms: number,
  timezone: string,
  kind: 'time' | 'date' | 'datetime' = 'time',
): string {
  const options: Intl.DateTimeFormatOptions =
    kind === 'time'
      ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
      : kind === 'date'
        ? { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' }
        : {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hourCycle: 'h23',
          };
  try {
    return `${new Intl.DateTimeFormat('en-US', { ...options, timeZone: timezone }).format(ms)} ${escapeMarkdownInline(timezone)}`;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    // Callers append the exact epoch even if Intl can't render this zone or instant.
    return `Local time unavailable in ${escapeMarkdownInline(timezone)}`;
  }
}

/** GTFS hours keep running past midnight on the same service day. */
export function fmtTimeSec(secs: number): string {
  const hours = Math.floor(secs / 3600)
    .toString()
    .padStart(2, '0');
  const minutes = Math.floor((secs % 3600) / 60)
    .toString()
    .padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Render a nullable scalar, or {@link EMPTY} when it is null, undefined, or an
 * empty string. Numeric `0` is a real value and renders as `"0"` — only null,
 * undefined, and `""` collapse to `none`. Pass `render` to wrap a present value
 * (e.g. a `#` colour prefix or a `°` unit suffix) so the affix never attaches to
 * the placeholder.
 */
export function orNone(
  value: string | number | null | undefined,
  render: (value: string | number) => string = String,
): string {
  return value == null || value === '' ? EMPTY : escapeMarkdownInline(render(value));
}

/** Render a lat/lon pair at exact precision — never rounded through `toFixed`. */
export function coords(lat: number, lon: number): string {
  return `${lat}, ${lon}`;
}

/**
 * Render a position at exact precision, or {@link EMPTY} when it is null/undefined —
 * so an absent position is explicit rather than a missing line.
 */
export function coordsOrNone(position: { lat: number; lon: number } | null | undefined): string {
  return position == null ? EMPTY : coords(position.lat, position.lon);
}

/**
 * Join a list, or render {@link EMPTY} when it is empty. Mirrors the existing
 * `arr.join(', ') || 'none'` idiom so an empty collection is explicit.
 */
export function listOrNone(items: readonly string[], separator = ', '): string {
  return items.length > 0 ? escapeMarkdownInline(items.join(separator)) : EMPTY;
}
