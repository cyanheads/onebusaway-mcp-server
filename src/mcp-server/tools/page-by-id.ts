/**
 * @fileoverview Select a page from an agency's filtered inventory.
 * @module mcp-server/tools/page-by-id
 */

/** Sort a copy so callers sharing one upstream response see the same source order. */
export function pageById<T>(
  matches: readonly T[],
  id: (row: T) => string,
  offset: number,
  limit: number,
) {
  const total = matches.length;
  if (offset >= total) return { rows: [], total };
  const sorted = matches.toSorted((a, b) => {
    const left = id(a);
    const right = id(b);
    return left < right ? -1 : left > right ? 1 : 0;
  });
  const end = offset + limit;
  return { rows: sorted.slice(offset, end), total, ...(end < total && { nextOffset: end }) };
}
