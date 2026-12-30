import { describe, expect, it, vi } from 'vitest';
import type { Crop, DraftToken } from '../../src/scanJob/book/bookDraft';
import { FIRST_SIDE, TokenPictures, type HeldPicture } from '../../src/tokens/TokenPictures';

interface Drawn {
  readonly crop: Crop;
  readonly side: number;
  readonly signal: AbortSignal;
  readonly finish: () => void;
  readonly fail: (error: Error) => void;
  readonly picture: { readonly width: number; readonly height: number; closed: boolean; close: () => void };
}

/** Pictures whose drawing the test finishes, each one known by what it was drawn for. */
function rig(): { pictures: TokenPictures<Drawn['picture']>; drawn: Drawn[]; told: () => number } {
  const drawn: Drawn[] = [];
  let tells = 0;
  const pictures = new TokenPictures<Drawn['picture']>((crop, side, signal) => new Promise((resolve, reject) => {
    const picture = { width: side, height: side, closed: false, close: () => { picture.closed = true; } };
    drawn.push({ crop, side, signal, picture, finish: () => resolve(picture), fail: (error) => reject(error) });
  }));
  pictures.subscribe(() => {
    tells++;
  });
  return { pictures, drawn, told: () => tells };
}

const token = (id: string, page: number, x = 10): DraftToken => ({ id, name: id, crop: { page, rect: [x, 10, x + 100, 110] } });
const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

describe('a token\'s picture in the list', () => {
  it('is drawn once for its square and side, however often a list asks', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight]);
    expect(drawn).toHaveLength(0);
    pictures.want(wight, 90);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    pictures.want(wight, 90);
    expect([drawn.length, drawn[0]?.side, pictures.picture('wight') === drawn[0]?.picture]).toEqual([1, 90, true]);
  });

  it('is drawn as a token is drawn, before any list asks, at the side last asked for', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([]);
    pictures.follow([wight]);
    expect([drawn.length, drawn[0]?.side]).toEqual([1, FIRST_SIDE]);
    pictures.want(wight, 90);
    drawn[1]?.finish();
    await settled();
    pictures.follow([wight, token('hag', 4)]);
    expect([drawn.length, drawn[2]?.side, drawn[0]?.signal.aborted]).toEqual([3, 90, true]);
  });

  it('keeps the old picture while a moved square is drawn, and swaps it for the new one at once, closing the old', async () => {
    const { pictures, drawn, told } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight]);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    const first = drawn[0]?.picture;
    const moved = token('wight', 2, 14);
    pictures.follow([moved]);
    expect([drawn.length, pictures.picture('wight') === first, first?.closed]).toEqual([2, true, false]);
    const before = told();
    drawn[1]?.finish();
    await settled();
    expect([pictures.picture('wight') === drawn[1]?.picture, first?.closed, told() - before]).toEqual([true, true, 1]);
  });

  it('is not drawn again for a token whose square did not change, though the book\'s tokens are new objects', async () => {
    const { pictures, drawn } = rig();
    pictures.follow([token('wight', 2)]);
    pictures.want(token('wight', 2), 90);
    drawn[0]?.finish();
    await settled();
    pictures.follow([token('wight', 2)]);
    pictures.want(token('wight', 2), 90);
    expect(drawn).toHaveLength(1);
  });

  it('is let go with its token, and a picture under way for it is stopped', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight, token('hag', 3)]);
    pictures.want(wight, 90);
    pictures.want(token('hag', 3), 90);
    drawn[0]?.finish();
    await settled();
    pictures.follow([]);
    drawn[1]?.finish();
    await settled();
    expect([pictures.picture('wight'), pictures.picture('hag'), drawn[0]?.picture.closed, drawn[1]?.signal.aborted, drawn[1]?.picture.closed]).toEqual([null, null, true, true, true]);
  });

  it('goes with the book, every picture closed and none drawn after', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight]);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    pictures.dispose();
    pictures.want(token('hag', 3), 90);
    expect([pictures.picture('wight'), drawn[0]?.picture.closed, drawn.length]).toEqual([null, true, 1]);
  });

  it('retries via want() after a crop update fails while an earlier picture is still held', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { pictures, drawn } = rig();
      const wight = token('wight', 2, 10);
      pictures.follow([wight]);
      pictures.want(wight, 90);
      drawn[0]?.finish();
      await settled();
      const first = drawn[0]?.picture;

      const moved = token('wight', 2, 24);
      pictures.follow([moved]);
      expect(drawn).toHaveLength(2);
      drawn[1]?.fail(new Error('transient render failure'));
      await settled();
      expect(pictures.picture('wight')).toBe(first);

      // Unrelated follow() updates do not loop-retry the failed crop, while explicit want() retries it.
      pictures.follow([moved, token('hag', 3)]);
      expect(drawn.filter((item) => item.crop === moved.crop)).toHaveLength(1);

      pictures.want(moved, 90);
      expect(drawn.filter((item) => item.crop === moved.crop)).toHaveLength(2);
      drawn.at(-1)?.finish();
      await settled();
      expect(pictures.picture('wight')).toBe(drawn.at(-1)?.picture);
      expect(first?.closed).toBe(true);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('is drawn again where its figure is cut out otherwise, its square the same', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight]);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    const cut: DraftToken = { ...wight, crop: { ...wight.crop, cut: {} } };
    const touched: DraftToken = { ...wight, crop: { ...wight.crop, cut: { marks: [{ keep: false, radius: 3, points: [20, 20] }] } } };
    pictures.follow([cut]);
    drawn[1]?.finish();
    await settled();
    pictures.follow([touched]);
    pictures.follow([{ ...touched, crop: { ...touched.crop } }]);
    expect(drawn.map(({ crop }) => crop.cut)).toEqual([undefined, {}, touched.crop.cut]);
  });

  it('stays as it is where a change is taken back before its picture was drawn', async () => {
    const { pictures, drawn } = rig();
    const wight = token('wight', 2);
    pictures.follow([wight]);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    pictures.follow([{ ...wight, crop: { ...wight.crop, cut: {} } }]);
    pictures.follow([wight]);
    drawn[1]?.finish();
    await settled();
    expect([drawn[1]?.signal.aborted, pictures.picture('wight') === drawn[0]?.picture, drawn[1]?.picture.closed]).toEqual([true, true, true]);
  });

  it('are drawn anew where the pages show otherwise, each shown as it was until then', async () => {
    let layers = 0;
    const drawn: { finish: () => void; picture: { width: number; height: number; close: () => void } }[] = [];
    const pictures = new TokenPictures((_crop, side) => new Promise<HeldPicture>((resolve) => {
      const picture = { width: side, height: side, close: () => undefined };
      drawn.push({ picture, finish: () => resolve(picture) });
    }), () => layers);
    const wight = token('wight', 2);
    pictures.follow([wight]);
    pictures.want(wight, 90);
    drawn[0]?.finish();
    await settled();
    pictures.drawAnew();
    const same = drawn.length;
    layers = 1;
    pictures.drawAnew();
    const meanwhile = pictures.picture('wight') === drawn[0]?.picture;
    drawn[1]?.finish();
    await settled();
    expect([same, meanwhile, drawn.length, pictures.picture('wight') === drawn[1]?.picture]).toEqual([1, true, 2, true]);
  });
});
