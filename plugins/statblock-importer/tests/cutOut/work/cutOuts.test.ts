import { describe, expect, it, vi } from 'vitest';
import type { PageArt } from '../../../src/cutOut/cutOut';
import { CutHost } from '../../../src/cutOut/work/CutHost';
import { CutOuts } from '../../../src/cutOut/work/CutOuts';
import type { Crop } from '../../../src/scanJob/book/bookDraft';

const CROP: Crop = { page: 0, rect: [200, 200, 300, 300], cut: {} };

function artOf(red: number): PageArt {
  const image = { width: 1024, height: 1024, rgba: new Uint8ClampedArray(1024 * 1024 * 4).fill(red) };
  return { source: 'stored', bare: image, art: image, known: { width: 1024, height: 1024, data: new Uint8Array(1024 * 1024) }, print: [] };
}

/** One worker's cutter, which every open book shares. */
function cutter(): CutHost {
  return new CutHost({
    prepare: () => ({ mask: () => Promise.reject(new Error('Not looked for.')), steer: () => Promise.reject(new Error('Not corrected.')) }),
    paper: () => null,
    settle: (bare) => bare,
    toBitmap: ({ width, height, rgba }) => Promise.resolve({ width, height, bitmap: null, rgba }),
    encode: () => Promise.resolve(new ArrayBuffer(1)),
  });
}

describe('the figures of a book\'s squares', () => {
  it('are those of the book as it is open now, not of its last opening with other layers on', async () => {
    const host = cutter();
    const opened = (red: number): CutOuts => new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), renderRevision: () => 1, pageArt: () => Promise.resolve(artOf(red)) }, { ask: (request) => host.answer(request) });
    const reds: (number | undefined)[] = [];
    for (const red of [130, 180]) reds.push((await opened(red).figure(CROP))?.bitmap.rgba?.[0]);
    expect(reds).toEqual([130, 180]);
  });

  it('read their page once, however often one is asked for at the same time', async () => {
    const host = cutter();
    const pageArt = vi.fn(() => Promise.resolve(artOf(130)));
    const cuts = new CutOuts({ pageSize: () => ({ width: 600, height: 800 }), pageArt }, { ask: (request) => host.answer(request) });
    const [figure, token] = await Promise.all([cuts.figure(CROP), cuts.token(CROP, null, 500)]);
    expect([pageArt.mock.calls.length, figure !== null, token !== null]).toEqual([1, true, true]);
  });
});
