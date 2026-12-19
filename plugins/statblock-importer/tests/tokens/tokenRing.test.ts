import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { memoryApp } from '../scanJob/scanFixtures';
import { appWithPictures, atlasTokens } from './atlasTokens';
import { openBook, squarePicture } from './tokenBookRig';
import { draw, importInto, square } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a token imported into an Atlas that names its token ring', () => {
  it('is drawn from the square grown so that the circle framed on the page is the ring\'s opening, also when its square moves', async () => {
    const { app, pictures } = appWithPictures(memoryApp());
    const atlas = atlasTokens(pictures, undefined, { opening: { x: 0.5, y: 0.5, radius: 0.4 }, outer: { x: 0.5, y: 0.5, radius: 0.5 } });
    const { job, sessions } = await openBook({ library: atlas, app, picture: squarePicture });
    const work = job.open();
    draw(work, 'Gnoll');
    await importInto(work, 'c1');
    const id = work.store.getState().draft?.tokens[0]?.id ?? '';
    work.book.edit({ type: 'moveToken', id, rect: square(70).rect });
    await work.book.save();
    // A square 120 points wide whose circle is the opening, 0.4 of the picture's side across, grows to 150 points.
    expect(atlas.calls.filter((call) => !call.startsWith('list'))).toEqual([
      'create c1 Gnoll square 2 25.125 25.375 175.125 175.375',
      'update t1 {"image":"square 2 55.125 25.375 205.125 175.375"}',
    ]);
    await sessions.dispose();
  });
});
