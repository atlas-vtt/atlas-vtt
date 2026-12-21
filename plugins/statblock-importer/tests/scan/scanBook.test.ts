import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EDGE_RASTER_WIDTH, OCR_RASTER_WIDTH, pageVocabulary, readBook, scanBoxes } from '../../src/scan/scanBook';
import type { GrayImage, OcrLine, ScanBox } from '../../src/scan/scanTypes';
import { scanBoxOf, type CachedBox } from './scanLabFormat';
import { BOX, drawnBook, PAGE, sameLineEngine, settled, type DrawnPage } from './scanPages';

const STATBLOCK: DrawnPage = { frames: [BOX] };
const PLAIN: DrawnPage = { frames: [] };
const SCALE = OCR_RASTER_WIDTH / PAGE.width;
const RECOGNISED: OcrLine = { text: 'AC 15', x0: 20, y0: 30, x1: 120, y1: 60, baseline: 58, words: [{ text: 'AC', confidence: 96, x0: 20, y0: 30, x1: 60, y1: 60 }, { text: '15', confidence: 93, x0: 80, y0: 32, x1: 120, y1: 60 }] };

/** The page of the box a scan hands out next, when it has come; none when the scan is over. */
async function pageOf(next: Promise<IteratorResult<ScanBox, void>>): Promise<number | undefined> {
  const result = await next;
  return result.done ? undefined : result.value.page;
}

async function collect(boxes: AsyncGenerator<ScanBox, void, undefined>): Promise<ScanBox[]> {
  const out: ScanBox[] = [];
  for await (const box of boxes) out.push(box);
  return out;
}

/** Whether a rectangle of the recognised raster is the drawn box, found just inside its border. */
function isDrawnBox(rect: ScanBox['rect'], drawn = BOX): boolean {
  return (['x0', 'y0', 'x1', 'y1'] as const).every((side) => Math.abs(rect[side] - drawn[side] * SCALE) < 3 * SCALE);
}

describe('scanning a book for statblock boxes', () => {
  it('renders only pages whose layer shows a statblock, and recognises each band of each box', async () => {
    const book = drawnBook([STATBLOCK, PLAIN, STATBLOCK], false);
    const bands: GrayImage[] = [];
    const visited: number[] = [];
    const boxes = await collect(scanBoxes(book.source, sameLineEngine(RECOGNISED, bands), { onPage: (page) => visited.push(page) }));
    expect(visited).toEqual([0, 1, 2]);
    expect([...book.rendered].sort()).toEqual([`0@${EDGE_RASTER_WIDTH}`, `0@${OCR_RASTER_WIDTH}`, `2@${EDGE_RASTER_WIDTH}`, `2@${OCR_RASTER_WIDTH}`]);
    expect(boxes.map((box) => box.page)).toEqual([0, 2]);
    const [box] = boxes;
    expect(box?.scale).toBe(SCALE);
    expect(box && isDrawnBox(box.rect)).toBe(true);
    expect(box?.parts.map((part) => part.role)).toEqual(['column']);
    const part = box?.parts[0];
    const rect = part?.rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    expect(rect).toEqual({ x0: (box?.rect.x0 ?? 0) + 3, y0: (box?.rect.y0 ?? 0) + 3, x1: (box?.rect.x1 ?? 0) - 3, y1: (box?.rect.y1 ?? 0) - 3 });
    // the recogniser was given the band alone, cleaned: paper white, ink black
    expect(bands).toHaveLength(2);
    expect([bands[0]?.width, bands[0]?.height]).toEqual([rect.x1 - rect.x0, rect.y1 - rect.y0]);
    expect(new Set(bands[0]?.data)).toEqual(new Set([0, 255]));
    // what it read lies where the band lies on the page
    expect(part?.ocr).toEqual([{
      text: 'AC 15', x0: 20 + rect.x0, y0: 30 + rect.y0, x1: 120 + rect.x0, y1: 60 + rect.y0, baseline: 58 + rect.y0,
      words: [{ text: 'AC', confidence: 96, x0: 20 + rect.x0, y0: 30 + rect.y0, x1: 60 + rect.x0, y1: 60 + rect.y0 }, { text: '15', confidence: 93, x0: 80 + rect.x0, y0: 32 + rect.y0, x1: 120 + rect.x0, y1: 60 + rect.y0 }],
    }]);
    // the layer's words inside the band, in the same pixels; the chapter title above the box is none of them
    expect(part?.layer.map((word) => word.text)).toEqual(['AC 15', 'HP 81']);
    expect(part?.layer[0]).toEqual({ text: 'AC 15', x0: 60 * SCALE, x1: 85 * SCALE, y0: 150 * SCALE, y1: 160 * SCALE });
  });

  it('looks again at a number the box\u2019s reading leaves in doubt, in the band\u2019s cleaned picture, and keeps what it saw', async () => {
    const doubtful: OcrLine = { ...RECOGNISED, text: 'AC I5', words: RECOGNISED.words.map((word) => (word.text === '15' ? { ...word, text: 'I5' } : word)) };
    const looked: GrayImage[] = [];
    const engine = {
      ...sameLineEngine(doubtful),
      recogniseDigits: (image: GrayImage): Promise<string> => {
        looked.push(image);
        return Promise.resolve(' 15 ');
      },
    };
    const [box] = await collect(scanBoxes(drawnBook([STATBLOCK], false).source, engine));
    const part = box?.parts[0];
    const rect = part?.rect ?? { x0: 0, y0: 0, x1: 0, y1: 0 };
    // the word that read "I5", where it lies on the page
    expect(part?.looks).toEqual([{ rect: { x0: 80 + rect.x0, y0: 32 + rect.y0, x1: 120 + rect.x0, y1: 60 + rect.y0 }, text: '15' }]);
    // two pictures of that word read alike, so the third was not taken: eight pixels around it, and twenty
    expect(looked.map((image) => [image.width, image.height])).toEqual([[40 + 16, 28 + 16], [40 + 40, 28 + 40]]);
    expect(looked.every((image) => [...new Set(image.data)].every((value) => value === 0 || value === 255))).toBe(true);
    expect(readBook(box ? [box] : [], new Map())[0]).toMatchObject({ fields: { ac: 15 } });
    expect(readBook(box ? [box] : [], new Map())[0]?.flags).not.toContain('ac-doubtful');
  });

  it('takes no second look with a recogniser that has none, or where no number is in doubt', async () => {
    const doubtful: OcrLine = { ...RECOGNISED, text: 'AC I5', words: RECOGNISED.words.map((word) => (word.text === '15' ? { ...word, text: 'I5' } : word)) };
    const [without] = await collect(scanBoxes(drawnBook([STATBLOCK], false).source, sameLineEngine(doubtful)));
    expect(without?.parts[0]?.looks).toBeUndefined();
    let asked = 0;
    const engine = {
      ...sameLineEngine(RECOGNISED),
      recogniseDigits: (): Promise<string> => {
        asked++;
        return Promise.resolve('15');
      },
    };
    const [sure] = await collect(scanBoxes(drawnBook([STATBLOCK], false).source, engine));
    expect(sure?.parts[0]?.looks).toBeUndefined();
    expect(asked).toBe(0);
  });

  it('renders a page small only, when it shows the sign of a statblock and no box', async () => {
    const book = drawnBook([{ frames: [], strokes: [] }], false);
    const marked = { ...book.source, layerLines: () => Promise.resolve([{ text: 'MOD SAVE MOD SAVE', x0: 60, y0: 150, x1: 160, y1: 160, words: [] }]) };
    expect(await collect(scanBoxes(marked, sameLineEngine(RECOGNISED)))).toEqual([]);
    expect(book.rendered).toEqual([`0@${EDGE_RASTER_WIDTH}`]);
  });

  it('finds the same box in a picture averaged from the large one, when asked to render each page once', async () => {
    const book = drawnBook([STATBLOCK, PLAIN], false);
    const [box, ...others] = await collect(scanBoxes(book.source, sameLineEngine(RECOGNISED), { renderOnce: true }));
    expect(book.rendered).toEqual([`0@${OCR_RASTER_WIDTH}`]);
    expect(others).toEqual([]);
    expect(box?.rect).toSatisfy((rect: ScanBox['rect']) => isDrawnBox(rect));
    const [twice] = await collect(scanBoxes(drawnBook([STATBLOCK], false).source, sameLineEngine(RECOGNISED)));
    for (const side of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs((box?.rect[side] ?? 0) - (twice?.rect[side] ?? 0))).toBeLessThanOrEqual(5);
  });

  it('adds a frame beside a statblock to it when the frame reads like the body of one', async () => {
    const runOn = { x0: 290, y0: 100, x1: 500, y1: 400 };
    const book = drawnBook([{ frames: [BOX, runOn] }], false);
    const body: OcrLine = { ...RECOGNISED, text: 'Bite. Melee Attack Roll: +4', words: [] };
    const [box, ...others] = await collect(scanBoxes(book.source, sameLineEngine(body)));
    expect(others).toEqual([]);
    expect(box?.parts.map((part) => [part.role, part.continued])).toEqual([['column', undefined], ['column', true]]);
    expect(box && isDrawnBox(box.rect)).toBe(true);
    const sidebar: OcrLine = { ...RECOGNISED, text: 'Hounds of the Hills', words: [] };
    const alone = await collect(scanBoxes(drawnBook([{ frames: [BOX, runOn] }], false).source, sameLineEngine(sidebar)));
    expect(alone.map((each) => each.parts.length)).toEqual([1]);
  });

  it('collects the layer’s words of the pages around the boxes', async () => {
    const box: ScanBox = { page: 0, rect: { x0: 0, y0: 0, x1: 10, y1: 10 }, scale: 1, parts: [] };
    const pages = await pageVocabulary(drawnBook([STATBLOCK, PLAIN, STATBLOCK], false).source, [box]);
    expect([...pages.keys()]).toEqual([0, 1]);
    expect([...(pages.get(1) ?? [])]).toEqual([['nothing', 1], ['of', 1], ['note', 1]]);
  });
});

describe('several pages in flight', () => {
  const pages = [STATBLOCK, STATBLOCK, STATBLOCK, STATBLOCK, STATBLOCK];

  it('hands the boxes out in page order, whatever order the pages are done in, and holds no more pages than asked', async () => {
    const book = drawnBook(pages, true);
    const visited: number[] = [];
    const scan = scanBoxes(book.source, sameLineEngine(RECOGNISED), { pagesInFlight: 2, onPage: (page) => visited.push(page) });
    const first = scan.next();
    await settled();
    expect(visited).toEqual([0, 1]);
    expect(book.rendered).toHaveLength(2);
    // the second page is done first: nothing is handed out, and no third page is begun
    book.show(1);
    await settled();
    expect(visited).toEqual([0, 1]);
    book.show(0);
    expect(await pageOf(first)).toBe(0);
    const second = scan.next();
    await settled();
    expect(await pageOf(second)).toBe(1);
    expect(visited).toEqual([0, 1, 2]);
    const third = scan.next();
    await settled();
    expect(visited).toEqual([0, 1, 2, 3]);
    book.show(4);
    book.show(3);
    book.show(2);
    expect(await pageOf(third)).toBe(2);
    expect((await collect(scan)).map((box) => box.page)).toEqual([3, 4]);
    expect(book.rendered.filter((picture) => picture.endsWith(`@${OCR_RASTER_WIDTH}`))).toEqual([0, 1, 2, 3, 4].map((page) => `${page}@${OCR_RASTER_WIDTH}`));
  });

  it('works on four pages at once unless told otherwise', async () => {
    const book = drawnBook([...pages, ...pages], true);
    const scan = scanBoxes(book.source, sameLineEngine(RECOGNISED));
    const first = scan.next();
    await settled();
    expect(book.rendered).toHaveLength(4);
    for (let page = 0; page < 10; page++) book.show(page);
    expect(await pageOf(first)).toBe(0);
    expect((await collect(scan)).map((box) => box.page)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('learns the usual widths in page order, though a later page is done first', async () => {
    // art over the last page's box draws an upright line inside it, nearer to the anchor than the box's own side
    const withArt: DrawnPage = { frames: [BOX], strokes: [[245, 120, 480]] };
    const lastOf = async (book: readonly DrawnPage[]): Promise<ScanBox | undefined> => {
      const drawn = drawnBook(book, true);
      const scan = collect(scanBoxes(drawn.source, sameLineEngine(RECOGNISED), { pagesInFlight: book.length }));
      await settled();
      for (let page = book.length - 1; page >= 0; page--) {
        drawn.show(page);
        await settled();
      }
      return (await scan).at(-1);
    };
    const learnt = await lastOf([...pages, withArt]);
    expect(learnt?.rect).toSatisfy((rect: ScanBox['rect']) => isDrawnBox(rect));
    const unlearnt = await lastOf([withArt]);
    expect(unlearnt?.rect).toSatisfy((rect: ScanBox['rect']) => isDrawnBox(rect, { ...BOX, x1: 245 }));
  });

  it('goes on from where an earlier scan stopped as the whole scan would, with the widths the pages before taught', async () => {
    // art over the last page's box draws an upright line inside it, which only learnt widths see past
    const withArt: DrawnPage = { frames: [BOX], strokes: [[245, 120, 480]] };
    const book = [...pages, withArt];
    const done: { page: number; widths: readonly number[] }[] = [];
    const whole = await collect(scanBoxes(drawnBook(book, false).source, sameLineEngine(RECOGNISED), { pagesInFlight: 3, onPageDone: (page, widths) => done.push({ page, widths }) }));
    expect(done.map((each) => each.page)).toEqual([0, 1, 2, 3, 4, 5]);
    const learnt = done[4]?.widths ?? [];
    expect(learnt).toHaveLength(5);
    const visited: number[] = [];
    const resumed = drawnBook(book, false);
    const after = await collect(scanBoxes(resumed.source, sameLineEngine(RECOGNISED), { from: { page: 5, widths: learnt }, onPage: (page) => visited.push(page) }));
    expect(visited).toEqual([5]);
    expect(resumed.rendered.every((picture) => picture.startsWith('5@'))).toBe(true);
    expect(after).toEqual(whole.filter((box) => box.page === 5));
    expect(after[0]?.rect).toSatisfy((rect: ScanBox['rect']) => isDrawnBox(rect));
    const unlearnt = await collect(scanBoxes(drawnBook(book, false).source, sameLineEngine(RECOGNISED), { from: { page: 5, widths: [] } }));
    expect(unlearnt[0]?.rect).toSatisfy((rect: ScanBox['rect']) => isDrawnBox(rect, { ...BOX, x1: 245 }));
  });

  it('stops when asked to: nothing new is begun, and the work under way comes to rest first', async () => {
    const book = drawnBook(pages, true);
    const bands: GrayImage[] = [];
    const visited: number[] = [];
    const abort = new AbortController();
    const scan = scanBoxes(book.source, sameLineEngine(RECOGNISED, bands), { signal: abort.signal, pagesInFlight: 2, onPage: (page) => visited.push(page) });
    let ended: unknown = null;
    const first = scan.next().catch((error: unknown) => {
      ended = error;
    });
    await settled();
    abort.abort(new Error('closed'));
    await settled();
    expect(ended).toBeNull();
    book.show(1);
    book.show(0);
    await first;
    expect(ended).toEqual(new Error('closed'));
    expect(visited).toEqual([0, 1]);
    expect(bands).toEqual([]);
    expect(book.rendered).toHaveLength(2);
  });

  it('does not begin when it was stopped before', async () => {
    const book = drawnBook(pages, false);
    const abort = new AbortController();
    abort.abort(new Error('closed'));
    await expect(collect(scanBoxes(book.source, sameLineEngine(RECOGNISED), { signal: abort.signal }))).rejects.toThrow('closed');
    expect(book.rendered).toEqual([]);
  });

  it('hands out the pages before one that fails, then fails once the work under way has come to rest', async () => {
    const book = drawnBook(pages, true);
    const visited: number[] = [];
    const scan = scanBoxes(book.source, sameLineEngine(RECOGNISED), { pagesInFlight: 3, onPage: (page) => visited.push(page) });
    const first = scan.next();
    await settled();
    book.show(1, new Error('page 1 is torn'));
    book.show(0);
    expect(await pageOf(first)).toBe(0);
    let ended: unknown = null;
    const second = scan.next().catch((error: unknown) => {
      ended = error;
    });
    await settled();
    // the third page is still being drawn; the fourth was begun when the first was handed out
    expect(ended).toBeNull();
    book.show(2);
    book.show(3);
    await second;
    expect(ended).toEqual(new Error('page 1 is torn'));
    expect(visited).toEqual([0, 1, 2, 3]);
    expect(await scan.next()).toEqual({ done: true, value: undefined });
  });
});

describe('reading the boxes of a book', () => {
  const fixtures = JSON.parse(readFileSync(path.join(__dirname, 'fixtures', 'scanBoxes.json'), 'utf8')) as { id: string; box: CachedBox }[];
  const boxOf = (id: string): ScanBox => {
    const found = fixtures.find((fixture) => fixture.id === id);
    if (!found) throw new Error(`no fixture ${id}`);
    return scanBoxOf(found.box);
  };

  it('reads each box once, with the box it was read from', () => {
    const axeBeak = boxOf('axe-beak');
    const again: ScanBox = { ...axeBeak, rect: { ...axeBeak.rect, y1: axeBeak.rect.y1 - 20 } };
    const berserker = boxOf('berserker');
    const records = readBook([axeBeak, again, berserker], new Map());
    expect(records.map((record) => record.fields.name)).toEqual(['Axe Beak', 'Berserker']);
    expect(records[0]?.box).toBe(axeBeak);
    expect(records[1]?.box).toBe(berserker);
  });
});
