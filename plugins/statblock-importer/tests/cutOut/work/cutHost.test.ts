import { describe, expect, it, vi, type Mock } from 'vitest';
import type { Mask, PageArt } from '../../../src/cutOut/cutOut';
import { settleEdges } from '../../../src/cutOut/edges';
import { CutHost, type CutSteps } from '../../../src/cutOut/work/CutHost';
import type { CutRequest, Stroke } from '../../../src/cutOut/work/cutProtocol';
import type { Rect } from '../../../src/geometry/rect';
import type { RenderedImage } from '../../../src/source/pdfTypes';

const SIDE = 40;
type Inside = (x: number, y: number) => boolean;
const within = ([x0, y0, x1, y1]: Rect): Inside => (x, y) => x >= x0 && x < x1 && y >= y0 && y < y1;

function image(colour: readonly [number, number, number], solid: Inside): RenderedImage {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4);
  for (let at = 0; at < SIDE * SIDE; at++) rgba.set([...colour, solid(at % SIDE, Math.floor(at / SIDE)) ? 255 : 0], at * 4);
  return { width: SIDE, height: SIDE, rgba };
}

const mask = (value: (x: number, y: number) => number): Mask => ({ width: SIDE, height: SIDE, data: Uint8Array.from({ length: SIDE * SIDE }, (_, at) => value(at % SIDE, Math.floor(at / SIDE))) });
const alphaAt = ({ rgba }: { rgba: Uint8ClampedArray | null }, x: number, y: number): number => rgba![(y * SIDE + x) * 4 + 3]!;

const PAGE = image([200, 180, 160], () => true);
const FIGURE = within([10, 10, 30, 30]);
const STORED: PageArt = { source: 'stored', bare: PAGE, art: image([10, 20, 30], FIGURE), known: mask((x, y) => (FIGURE(x, y) ? 255 : 0)), print: [] };
const PAINTED: PageArt = { source: 'painted', bare: PAGE, art: null, known: mask(() => 128), print: [] };
const FRAMED: Rect = [5, 5, 35, 35];

/** Strokes as squares around their points; an edge as sharp as the likelihood. */
function steps(over: Partial<CutSteps> = {}, found = (): Mask => mask((x, y) => (FIGURE(x, y) ? 255 : 0))): CutSteps & { readonly look: Mock<() => Mask> } {
  const look = vi.fn(found);
  return {
    look,
    prepare: () => {
      let likely: Mask | null = null;
      const once = (): Mask => (likely ??= look());
      return {
        mask: () => Promise.resolve(once()),
        steer: (strokes, from = once()) => Promise.resolve({ ...from, data: from.data.map((value, at) => strokes.reduce((now, { keep, radius, points }) => (Math.max(Math.abs((at % SIDE) - points[0]!), Math.abs(Math.floor(at / SIDE) - points[1]!)) <= radius ? (keep ? 255 : 0) : now), value)) }),
      };
    },
    paper: () => null,
    settle: (bare, likely, known) => ({ ...bare, rgba: bare.rgba.map((value, at) => (at % 4 === 3 ? (known.data[at >> 2] === 0 ? 0 : likely.data[at >> 2]!) : value)) }),
    toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
    encode: (_image, square, side) => Promise.resolve(Float64Array.from([...square, side]).buffer),
    ...over,
  };
}

const asked = (request: Partial<CutRequest> & { readonly from?: CutRequest['from'] }): CutRequest => ({ key: 'a', strokes: [], wish: { kind: 'figure' }, ...request });
const stroke = (keep: boolean, x: number, y: number): Stroke => ({ keep, radius: 2, points: [x, y] });

async function figureOf(host: CutHost, request: CutRequest): Promise<{ rgba: Uint8ClampedArray | null }> {
  const answer = await host.answer(request);
  if (answer.kind !== 'figure' || !answer.figure) throw new Error(`No figure: ${answer.kind}`);
  return answer.figure;
}

const placedAsk = (): CutRequest => asked({ from: { art: { ...PAINTED, source: 'ground' }, framed: FRAMED } });

describe('cutting figures', () => {
  it('takes a figure the book stores as it is, and looks for none', async () => {
    const made = steps();
    const figure = await figureOf(new CutHost(made), asked({ from: { art: STORED, framed: FRAMED } }));
    expect([alphaAt(figure, 20, 20), alphaAt(figure, 5, 5)]).toEqual([255, 0]);
    expect(figure.rgba!.slice((20 * SIDE + 20) * 4, (20 * SIDE + 20) * 4 + 3)).toEqual(new Uint8ClampedArray([10, 20, 30]));
    expect(made.look).not.toHaveBeenCalled();
  });

  it('erases from a stored figure where told to, and leaves the rest as the book has it', async () => {
    const figure = await figureOf(new CutHost(steps()), asked({ from: { art: STORED, framed: FRAMED }, strokes: [stroke(false, 12, 12)] }));
    expect([alphaAt(figure, 12, 12), alphaAt(figure, 25, 25)]).toEqual([0, 255]);
  });

  it('adds to a stored figure what lies on the page there', async () => {
    const figure = await figureOf(new CutHost(steps()), asked({ from: { art: STORED, framed: FRAMED }, strokes: [stroke(true, 34, 20)] }));
    expect(alphaAt(figure, 34, 20)).toBe(255);
    expect(figure.rgba!.slice((20 * SIDE + 34) * 4, (20 * SIDE + 34) * 4 + 3)).toEqual(new Uint8ClampedArray([200, 180, 160]));
    expect(figure.rgba![(20 * SIDE + 20) * 4]).toBe(10);
  });

  it('finds a painted figure once, however often it is corrected', async () => {
    const made = steps();
    const host = new CutHost(made);
    await figureOf(host, asked({ from: { art: PAINTED, framed: FRAMED } }));
    const corrected = await figureOf(host, asked({ strokes: [stroke(false, 12, 12), stroke(true, 35, 35)] }));
    expect([alphaAt(corrected, 12, 12), alphaAt(corrected, 35, 35), alphaAt(corrected, 20, 20)]).toEqual([0, 255, 255]);
    expect(made.look).toHaveBeenCalledTimes(1);
  });

  it('takes a figure on paper by its page alone, and corrects it like one the book stores', async () => {
    const placed: PageArt = { ...PAINTED, source: 'ground' };
    const made = steps({ paper: () => ({ image: image([1, 2, 3], FIGURE), doubtful: false }) });
    const host = new CutHost(made);
    expect(alphaAt(await figureOf(host, asked({ from: { art: placed, framed: FRAMED } })), 20, 20)).toBe(255);
    expect(made.look).not.toHaveBeenCalled();
    const corrected = await figureOf(host, asked({ strokes: [stroke(false, 12, 12)] }));
    expect([alphaAt(corrected, 12, 12), alphaAt(corrected, 25, 25)]).toEqual([0, 255]);
    expect(corrected.rgba![(25 * SIDE + 25) * 4]).toBe(1);
  });

  it('uses the found outline where paper alone cannot distinguish the figure', async () => {
    const made = steps({ settle: settleEdges });
    const art: PageArt = { ...PAINTED, source: 'ground' };
    const figure = await figureOf(new CutHost(made), asked({ from: { art, framed: FRAMED } }));
    expect(made.look).toHaveBeenCalledTimes(1);
    expect(alphaAt(figure, 20, 20)).toBe(255);
    expect(alphaAt(figure, 2, 2)).toBe(0);
  });

  it('hands the print of the page to the one who looks', async () => {
    const made = steps();
    const prepare = vi.fn(made.prepare);
    const print: PageArt['print'] = [[1, 2, 30, 5]];
    await figureOf(new CutHost({ ...made, prepare }), asked({ from: { art: { ...PAINTED, print }, framed: FRAMED } }));
    expect(prepare).toHaveBeenCalledWith(PAGE, FRAMED, print, null);
  });

  it('looks at a figure on paper once where its page leaves something doubtful, and cuts it by both', async () => {
    const given: (Mask | null)[] = [];
    const paper: CutSteps['paper'] = (_bare, _known, seen) => {
      given.push(seen);
      return { image: image([1, 2, 3], seen ? within([10, 10, 30, 20]) : FIGURE), doubtful: !seen };
    };
    const made = steps({ paper });
    const host = new CutHost(made);
    const figure = await figureOf(host, placedAsk());
    await figureOf(host, placedAsk());
    expect([alphaAt(figure, 20, 15), alphaAt(figure, 20, 25)]).toEqual([255, 0]);
    expect([made.look.mock.calls.length, given.map((seen) => seen !== null)]).toEqual([1, [false, true, true]]);
  });

  it('cuts a doubtful figure by its page alone where it cannot be looked at', async () => {
    const blind = (): Promise<never> => Promise.reject(new Error('No graphics card.'));
    const made = steps({ paper: () => ({ image: image([1, 2, 3], FIGURE), doubtful: true }), prepare: () => ({ mask: blind, steer: blind }) });
    const told = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(alphaAt(await figureOf(new CutHost(made), placedAsk()), 20, 20)).toBe(255);
    expect(told).toHaveBeenCalledOnce();
    told.mockRestore();
  });

  it('tells the edge what the user said for certain', async () => {
    const settle = vi.fn(steps().settle);
    await figureOf(new CutHost(steps({ settle })), asked({ from: { art: PAINTED, framed: FRAMED }, strokes: [stroke(true, 33, 20), stroke(false, 12, 12)] }));
    const known = settle.mock.calls[0]![2].data;
    expect([known[20 * SIDE + 33], known[12 * SIDE + 12], known[25 * SIDE + 25]]).toEqual([255, 0, 128]);
  });

  it('lets a stroke add what the page rules out', async () => {
    const ruled: PageArt = { ...PAINTED, source: 'ground', known: mask((x) => (x > 30 ? 0 : 128)) };
    const figure = await figureOf(new CutHost(steps()), asked({ from: { art: ruled, framed: FRAMED }, strokes: [stroke(true, 35, 20)] }));
    expect(alphaAt(figure, 35, 20)).toBe(255);
  });

  it('says that it found nothing rather than hand over a speck', async () => {
    const speck = steps({}, () => mask((x, y) => (x === 20 && y === 20 ? 255 : 0)));
    expect(await new CutHost(speck).answer(asked({ from: { art: PAINTED, framed: FRAMED } }))).toEqual({ kind: 'figure', figure: null });
    expect(await new CutHost(speck).answer(asked({ from: { art: PAINTED, framed: FRAMED }, wish: { kind: 'token', square: FRAMED, side: 500 } }))).toEqual({ kind: 'token', pictures: null });
  });

  it('takes no neighbour beside the square for its figure', async () => {
    const beside: PageArt = { ...STORED, art: image([10, 20, 30], within([0, 0, 40, 4])) };
    expect(await new CutHost(steps()).answer(asked({ from: { art: beside, framed: FRAMED } }))).toEqual({ kind: 'figure', figure: null });
  });

  it('hands a token its square and the whole figure, with the square\'s place on it', async () => {
    const answer = await new CutHost(steps()).answer(asked({ from: { art: STORED, framed: FRAMED }, wish: { kind: 'token', square: [0, 5, 30, 35], side: 500 } }));
    if (answer.kind !== 'token' || !answer.pictures) throw new Error('No token.');
    expect([...new Float64Array(answer.pictures.image)]).toEqual([0, 5, 30, 35, 500]);
    // The figure is 20 pixels wide and starts at 10, 10.
    expect([...new Float64Array(answer.pictures.whole.image)]).toEqual([10, 10, 30, 30, 20]);
    expect(answer.pictures.whole.frame).toEqual({ x: -0.5, y: -0.25, side: 1.5 });
  });

  it('answers that art is gone which it never had or let go for later ones', async () => {
    const host = new CutHost(steps());
    expect(await host.answer(asked({}))).toEqual({ kind: 'gone' });
    for (const key of ['a', 'b', 'c', 'd', 'e']) await host.answer(asked({ key, from: { art: STORED, framed: FRAMED } }));
    expect(await host.answer(asked({ key: 'a' }))).toEqual({ kind: 'gone' });
    expect((await host.answer(asked({ key: 'e' }))).kind).toBe('figure');
  });
});
