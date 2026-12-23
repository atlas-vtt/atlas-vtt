import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { COVER_OPEN } from '../../src/panels/flight/coverOpen';
import type { PageBitmap } from '../../src/worker/protocol';
import { atSpeed, opened, untilSettled, VIEW, wait } from '../support/openWatch';
import { bookPages } from './pageTurnScene';

/**
 * What made a book's open stutter in the app, held here: the page asked to take the focus while its book flies (a
 * forced style pass as the flight sets out), a motion the compositor cannot run alone, the leaf of a cover turning open
 * starting a frame late behind where the cover had come, the clips of the panel changing in the frame the cover is
 * handed over, and a cover giving way with a second motion layered on its first.
 */

let pages: PageBitmap[] = [];

beforeAll(async () => {
  await page.viewport(VIEW.width, VIEW.height);
  pages = await bookPages(12);
});

const focus = HTMLElement.prototype.focus;

afterEach(() => {
  HTMLElement.prototype.focus = focus;
  atSpeed();
  document.body.replaceChildren();
});

const frame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
/** What the compositor can run alone: transforms and opacity. */
const COMPOSITED = new Set(['transform', 'translate', 'rotate', 'scale', 'opacity', 'offset', 'computedOffset', 'easing', 'composite']);

describe('a book opening onto two pages', () => {
  it('asks nothing of its page to take the focus while its book flies, and animates nothing the compositor cannot run', async () => {
    const asked: string[] = [];
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions): void {
      if (document.querySelector('.asi-panel[data-flying]')) asked.push(this.className);
      focus.call(this, options);
    };
    await opened(pages, { layout: 'spread', page: 5 }, false);
    const moved = new Set<string>();
    for (let tick = 0; tick < 240; tick++) {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        if (!(effect instanceof KeyframeEffect) || !(effect.target instanceof Element) || !effect.target.closest('.asi-panels, .asi-flight')) continue;
        for (const key of effect.getKeyframes()) for (const property of Object.keys(key)) if (!COMPOSITED.has(property)) moved.add(`${effect.target.className}: ${property}`);
      }
      await frame();
      if (tick > 10 && !document.querySelector('.asi-flight, .asi-page-turn__leaf')) break;
    }
    expect(asked, 'focus asked of a page whose book flies').toEqual([]);
    expect([...moved], 'properties the compositor cannot animate').toEqual([]);
  });

  it('turns its cover open from where the cover was as it was handed over, however long the frame that builds the leaf', async () => {
    let handed: number | null = null;
    const heard = (): void => {
      const now = document.timeline.currentTime;
      handed = typeof now === 'number' ? now : null;
      // A busy frame, as the app's was while it built the leaf.
      const until = performance.now() + 60;
      while (performance.now() < until) { /* busy */ }
    };
    window.addEventListener(COVER_OPEN, heard, true);
    await opened(pages, { layout: 'spread', page: 5 }, false);
    for (let tick = 0; tick < 240 && !document.querySelector('.asi-page-turn__strip'); tick++) await frame();
    await frame();
    window.removeEventListener(COVER_OPEN, heard, true);
    const starts = [...document.querySelectorAll('.asi-page-turn__strip')].flatMap((strip) => strip.getAnimations().map((animation) => animation.startTime));
    expect(handed, 'the cover handed over').not.toBeNull();
    expect(starts.length).toBeGreaterThan(0);
    for (const start of starts) expect(Math.abs(Number(start) - (handed ?? 0)), 'the leaf starting after the cover was handed over').toBeLessThan(2);
  });

  it('keeps every clip of its panel as it was in the frame its cover is handed over', async () => {
    const read = (): string => ['.asi-panel', '.asi-view', '.asi-book-spread'].map((selector) => {
      const element = document.querySelector(`.asi-panels ${selector}`);
      return `${selector} ${element ? getComputedStyle(element).overflow : '-'}`;
    }).join(', ');
    let before = '';
    let after = '';
    const listen = (): void => {
      before = read();
      queueMicrotask(() => { after = read(); });
    };
    window.addEventListener(COVER_OPEN, listen, true);
    await opened(pages, { layout: 'spread', page: 5 }, false);
    await untilSettled();
    window.removeEventListener(COVER_OPEN, listen, true);
    expect(before, 'the cover handed over').not.toBe('');
    expect(after).toBe(before);
  });
});

describe('a book opening onto one page', () => {
  it('moves its cover giving way to the page with one motion, not a second over the first', async () => {
    await opened(pages, { layout: 'single', page: 5 }, false);
    let most = 0;
    for (let tick = 0; tick < 240; tick++) {
      const face = document.querySelector('.asi-flight');
      if (!face && tick > 10) break;
      const motions = face?.getAnimations().filter((animation) => animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some((key) => 'translate' in key)).length ?? 0;
      most = Math.max(most, motions);
      await frame();
    }
    await wait(50);
    expect(most, 'motions of the cover at once').toBe(1);
  });
});
