import { describe, expect, it } from 'vitest';
import type { Rect } from '../../../plugins/statblock-importer/src/geometry/rect';
import { pageHighlightShapes } from '../../../plugins/statblock-importer/src/read/pageHighlightShapes';
import type { Highlight } from '../../../plugins/statblock-importer/src/read/readerTypes';
import { timeBound } from '../../helpers/timeBound';

/**
 * What building a full page of highlight shapes costs, with room beside one another: six columns of
 * small print, ten highlights of ten lines each, each built from fresh boxes. Run alone
 * (`npx vitest run --project perf tests/perf/importer/highlightShape.perf.test.ts`).
 */
describe('a page of 60 highlight shapes', () => {
  it('builds the shapes of a page of 60 highlights of 10 lines each, with room beside one another, in under 2 ms', () => {
    const page = (): Highlight[] => Array.from({ length: 60 }, (_, at) => {
      const [left, top] = [20 + (at % 6) * 98, 20 + Math.floor(at / 6) * 76];
      return { id: `h${at}`, page: 0, text: '', color: 'yellow', createdAt: at, rects: Array.from({ length: 10 }, (__, line): Rect => [left, top + line * 7.5, line === 9 ? left + 40 : left + 90, top + line * 7.5 + 7]) };
    });
    const runs: number[] = [];
    for (let run = 0; run < 15; run++) {
      const highlights = page();
      const start = performance.now();
      pageHighlightShapes(highlights);
      runs.push(performance.now() - start);
    }
    expect(Math.min(...runs)).toBeLessThan(timeBound(2));
  });
});
