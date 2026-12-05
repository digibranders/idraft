import { describe, expect, it } from 'vitest';

import { groupNames, pageRefs, rankLines, targetChoices } from './cann-evidence';
import type { CannKeyword } from '@/lib/api/types';
import { cannCheck, cannDetail, cannKeyword, cannPage } from '@/mocks/cannibalization-fixture';

const guide = cannPage('a', 'A', 12, { title: 'Guide to endpoint security tools', path: '/blog/endpoint-guide' });
const compared = cannPage('b', 'B', 9, { title: 'Endpoint security tools compared', path: '/blog/endpoint-compared' });
const pages = [guide, compared, cannPage('c', 'C', 1, { path: '/pricing' })];
const keyword = (verdict: CannKeyword['verdict'], extra: Partial<CannKeyword> = {}): CannKeyword =>
  cannKeyword('endpoint security', verdict, { pages, ...extra });
describe('pageRefs', () => {
  it('keeps the API order and gives each letter its chart token', () => {
    const refs = pageRefs(cannDetail(keyword('likely')));
    expect(refs.map((ref) => [ref.letter, ref.token])).toEqual([
      ['A', 'chart-1'],
      ['B', 'chart-2'],
      ['C', 'chart-3'],
    ]);
  });

  it('adds a page named only by a check, with the plus letter', () => {
    const detail = cannDetail(keyword('likely'));
    detail.urls.push({ url_id: 'z', url: 'https://example.com/z', path: '/z', title: null });
    const extra = pageRefs(detail).at(-1);
    expect(extra).toMatchObject({ id: 'z', letter: '+', token: 'chart-other', ranked: 0 });
  });
});

describe('rankLines', () => {
  const checks = [
    cannCheck('2026-11-01', { a: 3, b: 12 }),
    cannCheck('2026-11-02', { a: 3 }, { readable: false }),
    cannCheck('2026-11-03', { b: 5 }),
  ];

  it('has one line per page that ranked on enough checks, with a gap where it did not rank', () => {
    const detail = cannDetail(keyword('likely'), checks);
    const { dates, lines } = rankLines(detail, pageRefs(detail));
    expect(dates).toEqual(['2026-11-01', '2026-11-02', '2026-11-03']);
    expect(lines.map((line) => line.page.letter)).toEqual(['A', 'B']);
    expect(lines[0]?.values).toEqual([3, null, null]);
    expect(lines[1]?.values).toEqual([12, null, 5]);
  });
});

describe('targetChoices', () => {
  it("lists the keyword's own pages and leaves out a page only a check names", () => {
    const detail = cannDetail(keyword('likely', { target_url_id: 'b' }));
    detail.urls.push({ url_id: 'z', url: 'https://x.example/z', path: '/z', title: null });
    expect(targetChoices(detail).map((page) => [page.id, page.isTarget])).toEqual([
      ['a', false],
      ['b', false],
      ['c', false],
    ]);
  });
  it('marks the page that is the target', () => {
    const marked = [{ ...guide, is_target: true }, compared];
    const detail = cannDetail(keyword('likely', { pages: marked, target_url_id: 'a' }));
    expect(targetChoices(detail).map((page) => page.isTarget)).toEqual([true, false]);
  });
});

describe('groupNames', () => {
  it("names the groups in the keyword's order and skips an id that has no group", () => {
    const groups = [
      { id: 'g1', name: 'Services / Audits' },
      { id: 'g2', name: 'Blog' },
    ];
    expect(groupNames(['g2', 'gone', 'g1'], groups)).toEqual(['Blog', 'Services / Audits']);
    expect(groupNames([], groups)).toEqual([]);
  });
});
