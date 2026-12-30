import { describe, expect, it, vi } from 'vitest';
import type { PageFigure } from '../../src/cutOut/work/CutOuts';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { Figures } from '../../src/tokens/Figures';

interface Asked {
  readonly crop: Crop;
  readonly found: () => void;
  readonly none: () => void;
  readonly fail: () => void;
  closed: boolean;
}

function rig(revision = (): number => 0): { figures: Figures; asked: Asked[] } {
  const asked: Asked[] = [];
  const figures = new Figures((crop) => new Promise<PageFigure | null>((resolve, reject) => {
    const each: Asked = {
      crop, closed: false,
      found: () => resolve({ area: [0, 0, 10, 10], bitmap: { width: 1, height: 1, rgba: null, bitmap: { width: 1, height: 1, close: () => { each.closed = true; } } } } as PageFigure),
      none: () => resolve(null),
      fail: () => reject(new Error('The figure cutter crashed.')),
    };
    asked.push(each);
  }), revision);
  return { figures, asked };
}

const square = (x: number, marks = 0): Crop => ({ page: 1, rect: [x, 0, x + 50, 50], cut: marks > 0 ? { marks: Array.from({ length: marks }, () => ({ keep: true, radius: 2, points: [1, 1] })) } : {} });
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const seen = (figure: unknown): string => (figure ? 'figure' : 'none');

describe('the figures a book\'s screens show', () => {
  it('are cut once for all who ask at the same time, and again for other strokes', async () => {
    const { figures, asked } = rig();
    const all = [figures.use(square(0), seen), figures.use({ ...square(0) }, seen)];
    await settled();
    asked[0]?.found();
    const again = figures.use(square(0, 1), seen);
    await settled();
    asked[1]?.none();
    expect([await Promise.all(all), await again, asked.length]).toEqual([['figure', 'figure'], 'none', 2]);
  });

  it('are known as found or not once they are cut, and unknown before', async () => {
    const { figures, asked } = rig();
    const told = vi.fn();
    figures.subscribe(told);
    const before = figures.outcome(square(0));
    void figures.use(square(0), seen);
    void figures.use(square(60), seen);
    await settled();
    for (const each of asked) if (each.crop.rect[0] === 0) each.found(); else each.none();
    await settled();
    expect([before, figures.outcome(square(0)), figures.outcome(square(60)), told.mock.calls.length]).toEqual([null, 'found', 'none', 2]);
  });

  it('cut the one asked for last first, and none that nobody waits for any more', async () => {
    const { figures, asked } = rig();
    const left = new AbortController();
    const given = [square(0), square(60), square(120), square(180), square(240)].map((crop, at) => figures.use(crop, seen, at === 3 ? left.signal : undefined).catch(() => 'left'));
    left.abort();
    await settled();
    // Two were begun before the rest came; the last one drawn goes next, the one left is passed over.
    asked[0]?.found();
    asked[1]?.found();
    await settled();
    for (const each of asked.slice(2)) each.found();
    await settled();
    expect([asked.map(({ crop }) => crop.rect[0]), await Promise.all(given)]).toEqual([[0, 60, 240, 120], ['figure', 'figure', 'figure', 'left', 'figure']]);
  });

  it('let the pictures go but the last four, and none that is in use', async () => {
    const { figures, asked } = rig();
    let done = (): void => undefined;
    const held = figures.use(square(0), () => new Promise<void>((resolve) => { done = resolve; }));
    await settled();
    asked[0]?.found();
    await settled();
    for (let at = 1; at <= 6; at++) {
      const used = figures.use(square(at * 60), seen);
      await settled();
      asked[at]?.found();
      await used;
    }
    const during = asked.map(({ closed }) => closed);
    done();
    await held;
    figures.dispose();
    expect([during, asked.every(({ closed }) => closed)]).toEqual([[false, true, true, true, false, false, false], true]);
  });

  it('are cut again after a cut that failed, and for other layers of the page', async () => {
    let layers = 0;
    const { figures, asked } = rig(() => layers);
    const failed = figures.use(square(0), seen).catch(() => 'failed');
    await settled();
    asked[0]?.fail();
    const first = await failed;
    const second = figures.use(square(0), seen);
    await settled();
    asked[1]?.found();
    await second;
    layers = 1;
    const third = figures.use(square(0), seen);
    await settled();
    asked[2]?.none();
    expect([first, await second, await third]).toEqual(['failed', 'figure', 'none']);
  });

  it('are not remembered without end where none was found', async () => {
    const { figures, asked } = rig();
    for (let at = 0; at < 300; at++) {
      const used = figures.use(square(at), seen);
      await settled();
      asked[at]?.none();
      await used;
    }
    expect([figures.outcome(square(0)), figures.outcome(square(299))]).toEqual([null, 'none']);
  });
});
