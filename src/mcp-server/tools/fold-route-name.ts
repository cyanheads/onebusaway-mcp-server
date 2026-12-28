/**
 * @fileoverview Comparison form for agency route searches. Display text stays verbatim.
 * @module mcp-server/tools/fold-route-name
 */

/** Preserve separators: Sea–Tac matches Sea-Tac, while SeaTac remains distinct. */
export function foldRouteName(value: string): string {
  return (
    value
      .toLowerCase()
      // Remove marks before decomposition too, so ICU never has to reorder an unbounded run.
      .replaceAll(/\p{M}+/gu, '')
      .normalize('NFD')
      .replaceAll(/\p{M}+/gu, '')
      .replaceAll(/\p{Dash}/gu, '-')
      .replaceAll(/[‘’‚‛ʼ＇]/gu, "'")
      .replaceAll(/[“”„‟＂]/gu, '"')
      .trim()
      .replaceAll(/\s+/gu, ' ')
      .replaceAll(/ ?([/-]) ?/gu, '$1')
  );
}
