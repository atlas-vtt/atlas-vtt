import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import type { PageLayout } from '../../src/read/spreads';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * The token list's pictures frame by frame, in the real reader with the page workers' stand-ins: every animation frame
 * reads each row's canvas while a region takes as long to draw as in the PDF's worker, and a picture may never be empty or other than it was, whatever is pressed, wherever the
 * pages turn and after the book rested; a square moved shows its old picture until the new one, and nothing between.
 */

const NAMES = ['Barrow Wight', 'Mire Hag', 'Bone Drake'] as const;

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 800);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function canvasOf(opened: ToolBook, name: string): HTMLCanvasElement | null {
  return opened.host.querySelector<HTMLCanvasElement>(`.asi-token-side canvas[aria-label="${name}"]`);
}

/** What a canvas shows, as its size and a sum of its pixels; `empty` where it shows nothing, `fading` while it fades in. */
function seen(canvas: HTMLCanvasElement): string {
  const context = canvas.getContext('2d');
  if (!context || canvas.width === 0) return 'empty';
  if (getComputedStyle(canvas).opacity !== '1') return 'fading';
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let sum = 0;
  let lit = 0;
  for (let at = 0; at < pixels.length; at += 4) {
    const value = (pixels[at] ?? 0) + (pixels[at + 1] ?? 0) * 3 + (pixels[at + 2] ?? 0) * 7;
    sum = (sum + value * ((at / 4) % 251 + 1)) % 1_000_000_007;
    if (value > 0) lit++;
  }
  return lit === 0 ? 'empty' : `${canvas.width}x${canvas.height}:${sum}`;
}

/** Every animation frame until stopped, what each row on show shows, by its token's name. */
function watch(opened: ToolBook): () => Map<string, string[]> {
  const frames = new Map<string, string[]>(NAMES.map((name) => [name, []]));
  let going = true;
  const frame = (): void => {
    if (!going) return;
    for (const name of NAMES) {
      const canvas = canvasOf(opened, name);
      if (canvas) frames.get(name)?.push(seen(canvas));
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => {
    going = false;
    return frames;
  };
}

/** The frames that showed other than `before` for each name. */
function unlike(frames: Map<string, string[]>, before: Map<string, string>): string[] {
  return [...frames].flatMap(([name, shown]) => shown.filter((each) => each !== before.get(name)).map((each) => `${name}: ${each}`));
}

/** A region of a page takes this long to draw, as in the PDF's worker: a picture drawn anew shows for some frames. */
const REGION_MS = 250;
/** A region drawn slower than a page turned away and back takes. */
const SLOW_REGION_MS = 2000;

/** The book at page 4 with the token tool on, the whole book's list, and three tokens: on pages 4, 5 and 9. */
async function withThree(layout: PageLayout = 'spread', regionMs = REGION_MS): Promise<{ opened: ToolBook; before: Map<string, string> }> {
  const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 3, layout, regionMs });
  book = opened;
  await settle();
  act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click());
  await settle(100);
  const work = opened.job.tokens;
  if (!work) throw new Error('no token work');
  const at = opened.job.reader.store.getState().page;
  act(() => {
    work.book.edit({ type: 'addToken', crop: { page: at, rect: [80, 120, 260, 300] }, name: NAMES[0] });
    work.book.edit({ type: 'addToken', crop: { page: at + 1, rect: [330, 260, 470, 400] }, name: NAMES[1] });
    work.book.edit({ type: 'addToken', crop: { page: 8, rect: [120, 200, 300, 380] }, name: NAMES[2] });
  });
  for (let tries = 0; tries < 100 && NAMES.some((name) => !canvasOf(opened, name)?.dataset['drawn']); tries++) await settle(30);
  await settle();
  const before = new Map(NAMES.map((name) => {
    const canvas = canvasOf(opened, name);
    return [name, canvas ? seen(canvas) : 'none'];
  }));
  return { opened, before };
}

async function turn(opened: ToolBook, label: string, times: number, ms = 260): Promise<void> {
  for (let count = 0; count < times; count++) {
    const button = opened.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${label}"]`);
    if (!button) throw new Error(`no ${label}`);
    await userEvent.click(button);
    await settle(ms);
  }
}

async function list(opened: ToolBook, label: string): Promise<void> {
  const tab = [...opened.host.querySelectorAll<HTMLElement>('.asi-token-side [role="radio"]')].find((each) => each.textContent === label);
  if (!tab) throw new Error(`no ${label}`);
  await userEvent.click(tab);
  await settle();
}

describe('a token\'s picture in the list', () => {
  it('shows the same pixels in every frame while each of three rows is pressed in turn', async () => {
    const { opened, before } = await withThree();
    expect([...before.values()].filter((each) => each === 'empty' || each === 'none')).toEqual([]);
    const stop = watch(opened);
    for (const name of [NAMES[2], NAMES[0], NAMES[1]]) {
      const row = canvasOf(opened, name)?.closest('.asi-token-row');
      const show = row?.querySelector<HTMLButtonElement>('.asi-token-row__show');
      const target = show && !show.disabled ? show : row?.querySelector<HTMLElement>('.asi-token-row__name');
      if (!target) throw new Error(`no row ${name}`);
      await userEvent.click(target);
      await settle(1000);
    }
    const frames = stop();
    expect([unlike(frames, before), [...frames.values()].every((shown) => shown.length > 30)]).toEqual([[], true]);
  });

  it('shows the same pixels in every frame of five pages away and back, three times, the rows of the pages in view coming and going', async () => {
    const { opened, before } = await withThree('single');
    await list(opened, t('book.tokens.onPage'));
    const stop = watch(opened);
    for (let round = 0; round < 3; round++) {
      await turn(opened, t('book.nextPage'), 5);
      await turn(opened, t('book.previousPage'), 5);
    }
    const frames = stop();
    expect([unlike(frames, before), canvasOf(opened, NAMES[0]) !== null]).toEqual([[], true]);
  });

  it('shows the same pixels in every frame once the book rested, the renders of its pages let go, as rows come back', async () => {
    const { opened, before } = await withThree('single');
    await list(opened, t('book.tokens.onPage'));
    await turn(opened, t('book.nextPage'), 3);
    act(() => opened.job.rest());
    const stop = watch(opened);
    await turn(opened, t('book.previousPage'), 3);
    await list(opened, t('book.tokens.all'));
    await settle(600);
    const frames = stop();
    expect([unlike(frames, before), NAMES.every((name) => canvasOf(opened, name) !== null)]).toEqual([[], true]);
  });

  it('shows the old picture of a square moved a few pixels until the new one, and no frame between', async () => {
    const { opened, before } = await withThree('spread', SLOW_REGION_MS);
    const work = opened.job.tokens;
    const moved = work?.store.getState().draft?.tokens.find((token) => token.name === NAMES[0]);
    if (!work || !moved) throw new Error('no token');
    await list(opened, t('book.tokens.onPages'));
    const stop = watch(opened);
    act(() => work.book.edit({ type: 'moveToken', id: moved.id, rect: [86, 124, 266, 304] }));
    // Its row is made anew while the moved square is drawn, its page turned away and back: it shows the old picture too.
    await turn(opened, t('book.next'), 1, 10);
    await turn(opened, t('book.previous'), 1, 10);
    await settle(SLOW_REGION_MS + 500);
    const shown = stop().get(NAMES[0]) ?? [];
    const old = before.get(NAMES[0]);
    const last = shown.at(-1);
    expect([last !== old, last !== 'empty', shown.filter((each) => each !== old && each !== last)]).toEqual([true, true, []]);
  });

  it('lets a removed token\'s picture go, and every other once the book closes', async () => {
    const { opened } = await withThree();
    const work = opened.job.tokens;
    const tokens = work?.store.getState().draft?.tokens ?? [];
    const held = tokens.map((token) => opened.job.tokenPictures.picture(token.id));
    const [first] = tokens;
    if (!work || !first || held.some((picture) => picture === null)) throw new Error('no pictures');
    act(() => work.book.edit({ type: 'removeToken', id: first.id }));
    await settle(100);
    const removed = held.map((picture) => picture?.width === 0);
    await act(async () => opened.job.dispose());
    expect([removed, held.map((picture) => picture?.width === 0)]).toEqual([[true, false, false], [true, true, true]]);
  });
});
