import { describe, expect, it } from 'vitest';
import { findRepeating, isOffPage, isRepeating, keptInFlow, lineKey, linesApart, lineShape, type LinePlace } from '../../src/normalise/pageNoise';

const BODY = 'Body|9|000000|';

function place(key: string, x0: number, x1: number, y: number, style = 'Small|7|000000|', apart = true): LinePlace {
  return { key: lineKey(key), style, apart, x0, x1, y };
}

function book(pages: number, linesOf: (page: number) => LinePlace[]): LinePlace[][] {
  return Array.from({ length: pages }, (_, page) => linesOf(page));
}

describe('page noise', () => {
  it('tells text off the page by its centre', () => {
    expect(isOffPage([-80, 10, 10, 20], 612, 792)).toBe(true);
    expect(isOffPage([-10, 10, 80, 20], 612, 792)).toBe(false);
    expect(isOffPage([100, 790, 200, 800], 612, 792)).toBe(true);
  });

  it('compares text without case and, for folios, without digits', () => {
    expect(lineKey('  Prepared   for  A.B. ')).toBe('prepared for a.b.');
    expect(lineShape('Page 34')).toBe(lineShape('page 135'));
  });

  it('finds a watermark repeated word for word anywhere on the page', () => {
    const pages = book(10, () => [place('Prepared for Test Reader, order 0001', 0.4, 0.6, 0.5)]);
    expect(findRepeating(pages, new Set())).toEqual([expect.objectContaining({ kind: 'text', value: 'prepared for test reader, order 0001' })]);
  });

  it('finds folios by their shape only in the outer bands', () => {
    const pages = book(10, (page) => [place(`Page ${page + 1}`, 0.85, 0.89, 0.97), place(`Armor ${10 + page}`, 0.1, 0.3, 0.2, BODY)]);
    const repeating = findRepeating(pages, new Set([BODY]));
    expect(repeating.map((line) => line.kind)).toContain('shape');
    expect(isRepeating(place('Page 77', 0.85, 0.89, 0.97), repeating)).toBe(true);
    expect(isRepeating(place('Armor 12', 0.1, 0.3, 0.2, BODY), repeating)).toBe(false);
  });

  it('finds running lines by style in the outer bands, from their aligned edge', () => {
    const chapters = ['Chapter 1: Rules', 'Chapter 2: Adversaries of the Deep', 'Chapter 3: Tables'];
    const pages = book(12, (page) => [page % 2
      ? place(chapters[page % 3] ?? '', 0.1, 0.1 + 0.05 * (page % 3 + 2), 0.967)
      : place(chapters[page % 3] ?? '', 0.9 - 0.05 * (page % 3 + 2), 0.9, 0.967)]);
    const repeating = findRepeating(pages, new Set([BODY]));
    expect(repeating.filter((line) => line.kind === 'style')).toHaveLength(2);
    expect(isRepeating(place('Chapter 9: New', 0.1, 0.42, 0.967), repeating)).toBe(true);
    expect(isRepeating(place('Chapter 9: New', 0.1, 0.42, 0.5), repeating)).toBe(false);
  });

  it('never takes a line in the flow of text for a running line by shape or style', () => {
    const pages = book(10, (page) => [place(`Names: Fiddle ${page}`, 0.1, 0.5, 0.966, 'Body|9|000000|', false)]);
    expect(findRepeating(pages, new Set())).toEqual([]);
    const folios = book(10, (page) => [place(`${page + 1}`, 0.9, 0.92, 0.97)]);
    const repeating = findRepeating(folios, new Set());
    expect(isRepeating(place('42', 0.9, 0.92, 0.97, 'Small|7|000000|', false), repeating)).toBe(false);
  });

  it('tells lines standing apart from lines in the flow', () => {
    const body = (top: number): { bbox: [number, number, number, number] } => ({ bbox: [54, top, 300, top + 10] });
    // Near the foot a line looks up, near the head it looks down: towards the middle of the page.
    const footer = { bbox: [400, 760, 480, 768] as [number, number, number, number] };
    const watermark = { bbox: [300, 770, 560, 776] as [number, number, number, number] };
    const head = { bbox: [54, 20, 200, 28] as [number, number, number, number] };
    const nextToHead = { bbox: [54, 32, 200, 40] as [number, number, number, number] };
    expect(linesApart([body(700), body(712), body(724), footer, watermark, head, nextToHead], 792))
      .toEqual([true, false, false, true, false, false, true]);
  });

  it('never takes body text for a running line by style alone', () => {
    const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'];
    const pages = book(10, (page) => [place(`The last line reads ${words[page] ?? ''}`, 0.1, 0.45, 0.93, BODY)]);
    expect(findRepeating(pages, new Set([BODY]))).toEqual([]);
  });

  it('needs the line on 30 % of the pages and at least three', () => {
    const pages = book(10, (page) => (page < 2 ? [place('Rare header', 0.1, 0.3, 0.02)] : []));
    expect(findRepeating(pages, new Set())).toEqual([]);
    expect(findRepeating(book(2, () => [place('x', 0, 1, 0)]), new Set())).toEqual([]);
  });
});

describe('lines that repeat inside a text', () => {
  const line = (x: number, y: number): { bbox: [number, number, number, number] } => ({ bbox: [x, y, x + 100, y + 10] });
  const page = [line(40, 400), line(40, 412), line(40, 424), line(300, 400), line(300, 412), line(40, 780)];

  it('are kept where their stack says other things from page to page', () => {
    expect(keptInFlow(page, [false, true, true, true, true, true], 800)).toEqual([false, true, true, false, false, false]);
  });

  it('are kept where they stand a little further in, or centred under the others', () => {
    const wide = (x0: number, x1: number, y: number): { readonly bbox: readonly [number, number, number, number] } => ({ bbox: [x0, y, x1, y + 10] });
    expect(keptInFlow([wide(60, 240, 160), wide(64, 180, 172), wide(68, 200, 184)], [false, true, true], 800)).toEqual([false, true, true]);
    expect(keptInFlow([wide(60, 240, 160), wide(120, 180, 172)], [false, true], 800)).toEqual([false, true]);
    expect(keptInFlow([wide(60, 240, 160), wide(100, 400, 172)], [false, true], 800)).toEqual([false, false]);
  });

  it('are none where the stack repeats as a whole, or stands at the foot of the page', () => {
    expect(keptInFlow([line(40, 400), line(40, 412), line(40, 770), line(40, 782)], [true, true, false, true], 800)).toEqual([false, false, false, false]);
  });
});
