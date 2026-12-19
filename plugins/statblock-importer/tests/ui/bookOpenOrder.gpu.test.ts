import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import '../../styles/importer.scss';
import type { PageBitmap } from '../../src/worker/protocol';
import { pageMounted, stage } from '../support/flightStage';
import { atSpeed, opened, RATE, RECT, rectOf, slowDown, VIEW, wait } from '../support/openWatch';
import { bookPages } from './pageTurnScene';

/**
 * What a book's flights show whatever comes first on the way: the pages laid out anew while a restored book's cover
 * still flies, a book kept over the whole view asking for it as it opens, a press on the panel while it opens, a
 * cover leaving its page as the book is minimised, a cover giving way to a page alone. Played slowed down.
 */

let pages: PageBitmap[] = [];

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
  pages = await bookPages(12);
});

afterEach(() => {
  atSpeed();
  slowWatches(0);
  document.body.replaceChildren();
});

const flying = (): HTMLElement | null => document.querySelector<HTMLElement>('.asi-flight');

/** A page of the book drawn where the cover does not lie: its panel shown, the page shown, and not under the cover. */
function pageBeside(): string | null {
  const frame = document.querySelector('.asi-panel');
  if (!frame || Number(getComputedStyle(frame).opacity) < 0.02) return null;
  const face = rectOf(flying());
  for (const page of document.querySelectorAll('.asi-book-page')) {
    const box = rectOf(page);
    if (!box || box.width === 0 || getComputedStyle(page).visibility !== 'visible') continue;
    const under = face !== null && box.x >= face.x - 3 && box.y >= face.y - 3 && box.x + box.width <= face.x + face.width + 3 && box.y + box.height <= face.y + face.height + 3;
    if (!under) return JSON.stringify({ page: box, face, panel: getComputedStyle(frame).opacity });
  }
  return null;
}

/** Holds every watch of the page's changes made from now on back by `ms` (a busy machine), until called again with 0. */
const RealWatch = window.MutationObserver;
function slowWatches(ms: number): void {
  window.MutationObserver = ms <= 0 ? RealWatch : class extends RealWatch {
    constructor(callback: MutationCallback) {
      super((records, watch) => void setTimeout(() => callback(records, watch), ms));
    }
  };
}

describe('a book restored from the stash onto two pages', () => {
  it('shows none of its pages beside its cover while it flies, though they are laid out anew on its way and the flight hears of it late', async () => {
    const at = stage(RECT, false);
    await at.pictures.decode(at.covers.light, document);
    const handle = at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages }));
    await wait(800);
    handle.stash();
    await wait(1200);
    slowDown();
    slowWatches((300 * 0.35) / RATE);
    handle.show();
    // On the cover's way the reader lays its pages out anew, as a page settling its room does.
    const moving = flying()?.getAnimations()[0];
    const ms = Number(moving?.effect?.getTiming().duration ?? 400);
    setTimeout(() => {
      const area = document.querySelector<HTMLElement>('.asi-book-spread');
      if (area) area.style.left = '360px';
    }, (ms * 0.5) / RATE);
    const beside: string[] = [];
    let frames = 0;
    for (let shot = 0; shot < 2000; shot++) {
      const going = flying() !== null || document.querySelector('.asi-page-turn[data-settling]') !== null;
      if (!going && frames > 0) break;
      if (going) {
        frames++;
        const seen = pageBeside();
        if (seen) beside.push(seen);
      }
      await wait(5);
    }
    expect(frames, 'frames read').toBeGreaterThan(5);
    expect(beside).toEqual([]);
  });
});

describe('a book kept over the whole view', () => {
  it('flies onto its pages there: every frame draws the book, its cover or its panel', async () => {
    const at = stage(RECT, true);
    await at.pictures.decode(at.covers.light, document);
    const card = rectOf(at.cards[1] ?? null);
    at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages, full: true }), card);
    const empty: number[] = [];
    for (let frame = 0; frame < 90; frame++) {
      await new Promise((done) => requestAnimationFrame(done));
      const panel = document.querySelector<HTMLElement>('.asi-panel');
      const drawn = flying() !== null || document.querySelector('.asi-page-turn__leaf') !== null || (panel !== null && Number(getComputedStyle(panel).opacity) > 0.95);
      if (!drawn) empty.push(frame);
    }
    expect(empty).toEqual([]);
    expect(document.querySelector('.asi-panel')?.getAttribute('data-place')).toBe('full');
  });
});

describe('a panel whose book flies in', () => {
  it('shows no buttons to press until its book has landed, and a press right after it has works', async () => {
    const at = stage(RECT, false);
    await at.pictures.decode(at.covers.light, document);
    slowDown();
    at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages }), { x: 80, y: 700, width: 120, height: 155 });
    const shown: string[] = [];
    let flying = 0;
    for (let shot = 0; shot < 3000 && (flying === 0 || document.querySelector('.asi-panel[data-flying]')); shot++) {
      if (document.querySelector('.asi-panel[data-flying]')) flying++;
      const buttons = document.querySelector<HTMLElement>('.asi-panel__buttons');
      const style = buttons && getComputedStyle(buttons);
      if (flying > 0 && style && (Number(style.opacity) > 0 || style.pointerEvents !== 'none')) shown.push(`${style.opacity} ${style.pointerEvents}`);
      await wait(10);
    }
    expect(flying, 'frames read while it flies').toBeGreaterThan(5);
    expect(shown).toEqual([]);
    atSpeed();
    // The buttons come back over their own short fade: the press lands on them as soon as they take one.
    const close = document.querySelector<HTMLElement>('.asi-panel__close');
    expect(close).not.toBeNull();
    if (close) await userEvent.click(close, { timeout: 3000 });
    await wait(600);
    expect(document.querySelector('.asi-panel')).toBeNull();
  });
});

describe('a page whose book flies in', () => {
  it('takes no press while its book flies, and takes the same press once it has landed', async () => {
    const at = stage(RECT, false);
    await at.pictures.decode(at.covers.light, document);
    slowDown();
    at.layer.open(at.readerBook('light', at.covers.light, { layout: 'spread', page: 5, bitmaps: pages }), { x: 80, y: 700, width: 120, height: 155 });
    await pageMounted();
    // A button of the page, standing over the rest of it as the reader's Next page does in its bar.
    const host = document.querySelector<HTMLElement>('.asi-panel .asi-panel__host');
    const next = host?.createEl('button', { text: 'Next' });
    if (next) Object.assign(next.style, { position: 'absolute', left: '200px', top: '120px', zIndex: '10' });
    let pressed = 0;
    next?.addEventListener('click', () => pressed++);
    if (!next) throw new Error('no bar');
    for (let tries = 0; tries < 400 && !document.querySelector('.asi-flight'); tries++) await wait(5);
    for (let tries = 0; tries < 400 && Number(getComputedStyle(document.querySelector('.asi-panel')!).opacity) < 0.5; tries++) await wait(10);
    expect(document.querySelector('.asi-panel[data-flying]'), 'still flying').not.toBeNull();
    const { x, y, width, height } = next.getBoundingClientRect();
    expect(document.elementFromPoint(x + width / 2, y + height / 2)?.closest('.asi-panel'), 'the panel is where the press lands').not.toBeNull();
    await userEvent.click(next, { force: true });
    const inFlight = pressed;
    atSpeed();
    for (let tries = 0; tries < 400 && document.querySelector('.asi-panel[data-flying]'); tries++) await wait(10);
    expect(document.querySelector('.asi-panel__host')?.contains(document.activeElement), 'its keys, once it has landed').toBe(true);
    await userEvent.click(next, { force: true });
    expect([inFlight, pressed]).toEqual([0, 1]);
  });
});

describe('a book minimised', () => {
  for (const layout of ['single', 'spread'] as const) {
    it(`leaves no page beside its cover on any frame, though its frame keeps still, ${layout === 'single' ? 'one page' : 'two pages'}`, async () => {
      const at = stage(RECT, false);
      await at.pictures.decode(at.covers.light, document);
      const handle = at.layer.open(at.readerBook('light', at.covers.light, { layout, page: 5, bitmaps: pages }));
      await wait(800);
      slowDown();
      handle.stash();
      // In the app a frame was seen to stay where it stood as its cover flew off: the frame here keeps still too.
      for (const animation of document.querySelector('.asi-panel')?.getAnimations() ?? []) {
        if (animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((key) => key['translate'] !== undefined)) animation.cancel();
      }
      const beside: string[] = [];
      let frames = 0;
      for (let shot = 0; shot < 2000 && flying(); shot++) {
        frames++;
        const seen = pageBeside();
        if (seen) beside.push(seen);
        await wait(5);
      }
      expect(frames, 'frames read').toBeGreaterThan(3);
      expect(beside).toEqual([]);
    });
  }
});

/** Whether the flying face's picture has pixels to show: a canvas drawn, or an image loaded. */
function pictureReady(face: HTMLElement): boolean {
  const picture = face.querySelector('.asi-flight__picture');
  if (picture instanceof HTMLCanvasElement) return picture.width > 0 && picture.getContext('2d')?.getImageData(picture.width >> 1, picture.height >> 1, 1, 1).data[3] === 255;
  return picture instanceof HTMLImageElement && picture.complete && picture.naturalWidth > 0;
}

describe('a book minimised, frame by frame', () => {
  for (const layout of ['single', 'spread'] as const) {
    it(`is replaced by its whole cover at once, and nothing of its panel shows again, ${layout === 'single' ? 'one page' : 'two pages'}`, async () => {
      const at = stage(RECT, false);
      await at.pictures.decode(at.covers.light, document);
      const handle = at.layer.open(at.readerBook('light', at.covers.light, { layout, page: 5, bitmaps: pages }));
      await wait(800);
      handle.stash();
      // In the app an image the face made loaded the cover anew (`app://`, never at once as here) and had no picture for
      // its first frames: the face draws the cover decoded ahead, as it is made.
      const made = flying();
      expect(made?.querySelector('img'), 'an image the face loads anew').toBeNull();
      expect(made && pictureReady(made), 'the cover drawn as its flight is made').toBe(true);
      const empty: number[] = [];
      const dips: string[] = [];
      const shown: number[] = [];
      for (let at = 0; at < 120; at++) {
        await new Promise((done) => requestAnimationFrame(done));
        const face = flying();
        if (!face) break;
        const frame = document.querySelector('.asi-panel');
        const panel = !frame || getComputedStyle(frame).visibility !== 'visible' ? 0 : Number(getComputedStyle(frame).opacity);
        const cover = Number(getComputedStyle(face.querySelector('.asi-flight__body') ?? face).opacity);
        if (!pictureReady(face)) empty.push(at);
        // The page behind a cover not yet whole, its panel no longer whole: the map shows through both.
        if (panel < 0.99 && panel > 0.01 && cover < 0.99) dips.push(`${at}: panel ${panel}, cover ${cover}`);
        shown.push(panel);
      }
      expect(shown.length, 'frames read').toBeGreaterThan(3);
      expect(empty, 'frames of the cover with no picture').toEqual([]);
      expect(dips, 'the panel fading out across a cover not yet whole').toEqual([]);
      expect(shown.filter((panel, index) => index > 0 && panel > shown[index - 1]! + 0.01), 'the panel showing again').toEqual([]);
    });
  }
});

describe('a cover giving way to a page alone in a spread', () => {
  it('shows its picture and the page never at once: it goes to plain paper first', async () => {
    await opened(pages, { layout: 'spread', page: 11 });
    const both: string[] = [];
    for (let shot = 0; shot < 600; shot++) {
      const face = flying();
      if (!face && shot > 20) break;
      const looks = face ? [...face.querySelectorAll('.asi-flight__look')].map((look) => Number(getComputedStyle(look).opacity)) : [];
      const fading = face !== null && Number(getComputedStyle(face).opacity) < 1;
      if (fading && looks.some((opacity) => opacity > 0)) both.push(`${getComputedStyle(face).opacity} ${looks.join(',')}`);
      await wait(15);
    }
    expect(both).toEqual([]);
  });
});
