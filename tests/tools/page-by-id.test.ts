/** @fileoverview tests/tools/page-by-id.test.ts — paging one received agency inventory. */
import { expect, it } from 'vitest';
import { pageById } from '@/mcp-server/tools/page-by-id.js';

const ids = ['a_2', 'a_10', 'a_1'];
const identity = (id: string) => id;

it('pages by literal ID without changing the shared snapshot', () => {
  expect(pageById(ids, identity, 0, 2)).toEqual({
    rows: ['a_1', 'a_10'],
    total: 3,
    nextOffset: 2,
  });
  expect(pageById(ids, identity, 2, 2)).toStrictEqual({ rows: ['a_2'], total: 3 });
  expect(pageById(ids, identity, 3, 2)).toStrictEqual({ rows: [], total: 3 });
  expect(pageById([], identity, 0, 2)).toStrictEqual({ rows: [], total: 0 });
  expect(ids).toEqual(['a_2', 'a_10', 'a_1']);
});
