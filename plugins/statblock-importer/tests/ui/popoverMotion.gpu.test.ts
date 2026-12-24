import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import { box } from '../support/bookOnlyPanel';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * Enter and exit motion of reader popovers: origin-aware compositor animation (opacity + transform),
 * frame-0 click-through on exit, mirrored below/above motion, reduced-motion fade without transform,
 * seamless in-place Selection -> Highlight transition, and clean Highlight A -> Highlight B handoff
 * without corrupting `useInsideView` measurements.
 */

const UPPER: readonly Rect[] = [[72, 100, 189, 112]];
const FOOT: readonly Rect[] = [[72, 740, 189, 752]];
const FOOT_RIGHT: readonly Rect[] = [[470, 760, 600, 774]];

let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const nextFrame = (): Promise<number> => new Promise((done) => requestAnimationFrame(done));
const settle = (ms = 260): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

function withReducedMotion<T>(run: () => Promise<T>): Promise<T> {
  const asked = window.matchMedia.bind(window);
  const reduced = (query: string): MediaQueryList => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  });
  window.matchMedia = (query: string): MediaQueryList => (query.includes('reduce') ? reduced(query) : asked(query));
  return run().finally(() => {
    window.matchMedia = asked;
  });
}

/** The animated surface inside a popover (falls back to the popover itself). */
const surfaceOf = (popover: Element): Element => popover.querySelector('.asi-reader-popover__surface') ?? popover;

/** Parses a 2D CSS matrix into `{ scaleX, translateY }`, or identity for `'none'`. */
function parseTransform(transform: string): { readonly scaleX: number; readonly translateY: number } {
  if (!transform || transform === 'none') return { scaleX: 1, translateY: 0 };
  const match = /^matrix\(([^)]+)\)$/.exec(transform);
  if (!match?.[1]) return { scaleX: 1, translateY: 0 };
  const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()));
  return { scaleX: parts[0] ?? 1, translateY: parts[5] ?? 0 };
}

/** Parses `transform-origin` (`"Xpx Ypx"`) into `[x, y]`. */
function parseOrigin(origin: string): readonly [number, number] {
  const [x = 0, y = 0] = origin.split(' ').map((part) => Number.parseFloat(part));
  return [x, y];
}

function pageCoords(sheet: HTMLElement, rects: readonly Rect[]): { readonly x: number; readonly y: number } {
  const [left, top, right, bottom] = box(sheet);
  const [x0, y0, x1, y1] = rects[0] ?? [0, 0, 0, 0];
  return {
    x: left + (((x0 + x1) / 2) / PAGE.width) * (right - left),
    y: top + (((y0 + y1) / 2) / PAGE.height) * (bottom - top),
  };
}

function clickPoint(sheet: HTMLElement, coords: { readonly x: number; readonly y: number }): void {
  act(() => {
    sheet.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: coords.x, clientY: coords.y }));
    sheet.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: coords.x, clientY: coords.y }));
  });
}

async function setupBook(highlights: readonly { readonly id: string; readonly rects: readonly Rect[] }[]): Promise<{ readonly one: ToolBook; readonly sheet: HTMLElement }> {
  const one = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 4, layout: 'single' });
  book = one;
  for (const h of highlights) {
    act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: h.id, page: 4, rects: h.rects, text: 'Open the gate', color: 'yellow', createdAt: 1 } }));
  }
  await settle(400);
  const sheet = one.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="4"]');
  if (!sheet) throw new Error('no page');
  return { one, sheet };
}

interface Sample {
  readonly opacity: number;
  readonly scaleX: number;
  readonly translateY: number;
  readonly transform: string;
}

function sampleOf(popover: Element): Sample {
  const style = getComputedStyle(surfaceOf(popover));
  const { scaleX, translateY } = parseTransform(style.transform);
  return { opacity: Number.parseFloat(style.opacity), scaleX, translateY, transform: style.transform };
}

function inside(inner: Element, outer: Element): boolean {
  const [left, top, right, bottom] = box(inner);
  const [oLeft, oTop, oRight, oBottom] = box(outer);
  return left >= oLeft - 0.5 && top >= oTop - 0.5 && right <= oRight + 0.5 && bottom <= oBottom + 0.5;
}

describe('reader popover enter and exit motion', () => {
  it('enters from reduced opacity and scale below the highlight and settles to 1 within 250ms', async () => {
    const { one, sheet } = await setupBook([{ id: 'h1', rects: UPPER }]);
    clickPoint(sheet, pageCoords(sheet, UPPER));

    const first = one.host.querySelector<HTMLElement>('.asi-reader-popover');
    if (!first) throw new Error('popover did not mount');
    const samples: Sample[] = [sampleOf(first)];
    for (let i = 0; i < 6; i++) {
      await nextFrame();
      const current = one.host.querySelector<HTMLElement>('.asi-reader-popover');
      if (current) samples.push(sampleOf(current));
    }

    const origin = parseOrigin(getComputedStyle(surfaceOf(first)).transformOrigin);
    const height = surfaceOf(first).getBoundingClientRect().height;
    expect(samples.some((s) => s.opacity < 0.95), `enter starts below full opacity: ${JSON.stringify(samples)}`).toBe(true);
    expect(samples.some((s) => s.scaleX < 0.995), `enter starts scaled down: ${JSON.stringify(samples)}`).toBe(true);
    expect(samples.some((s) => s.translateY < -0.2), `below enter rises from negative Y: ${JSON.stringify(samples)}`).toBe(true);
    expect(origin[1], 'below placement anchors transform-origin at top edge').toBeLessThanOrEqual(height * 0.2);

    await settle(250);
    const settled = sampleOf(first);
    expect([settled.opacity, settled.scaleX, Math.abs(settled.translateY) < 0.01]).toEqual([1, 1, true]);
  });

  for (const trigger of ['click-away', 'escape'] as const) {
    it(`exits smoothly with frame-0 click-through on ${trigger} before unmounting cleanly`, async () => {
      const { one, sheet } = await setupBook([{ id: 'h1', rects: UPPER }]);
      clickPoint(sheet, pageCoords(sheet, UPPER));
      await settle(260);
      const popover = one.host.querySelector<HTMLElement>('.asi-reader-popover');
      if (!popover) throw new Error('no popover');
      const [pLeft, pTop, pRight, pBottom] = box(popover);
      const center = { x: (pLeft + pRight) / 2, y: (pTop + pBottom) / 2 };
      expect(popover.contains(document.elementFromPoint(center.x, center.y))).toBe(true);

      if (trigger === 'escape') one.escape();
      else clickPoint(sheet, pageCoords(sheet, [[300, 400, 320, 420]]));

      // Frame 0: still mounted to animate out, immediately pointer-events: none and click-through.
      const exiting = one.host.querySelector<HTMLElement>('.asi-reader-popover');
      expect(exiting, 'popover stays mounted during exit animation').not.toBeNull();
      expect(getComputedStyle(exiting!).pointerEvents).toBe('none');
      expect(exiting!.contains(document.elementFromPoint(center.x, center.y)), 'clicks pass through on frame 0').toBe(false);

      const opacities: number[] = [];
      for (let i = 0; i < 14; i++) {
        const current = one.host.querySelector<HTMLElement>('.asi-reader-popover');
        if (current) opacities.push(sampleOf(current).opacity);
        await nextFrame();
      }
      expect(opacities.some((v) => v > 0.05 && v < 0.95), `mid-exit opacity strictly between 0 and 1: ${JSON.stringify(opacities)}`).toBe(true);

      await settle(220);
      expect(one.host.querySelector('.asi-reader-popover')).toBeNull();
    });
  }

  it('mirrors vertical motion and transform-origin when placed above a low highlight', async () => {
    const { one, sheet } = await setupBook([{ id: 'low', rects: FOOT }]);
    clickPoint(sheet, pageCoords(sheet, FOOT));

    const first = one.host.querySelector<HTMLElement>('.asi-reader-popover');
    if (!first) throw new Error('no popover');
    const enterSamples: Sample[] = [sampleOf(first)];
    for (let i = 0; i < 6; i++) {
      await nextFrame();
      enterSamples.push(sampleOf(first));
    }
    const surface = surfaceOf(first);
    const [, originY] = parseOrigin(getComputedStyle(surface).transformOrigin);
    const height = surface.getBoundingClientRect().height;
    expect(originY, 'above placement anchors transform-origin at bottom edge').toBeGreaterThanOrEqual(height * 0.8);
    expect(enterSamples.some((s) => s.translateY > 0.2), `above enter comes from positive Y: ${JSON.stringify(enterSamples)}`).toBe(true);

    await settle(250);
    one.escape();
    const exitSamples: Sample[] = [];
    for (let i = 0; i < 10; i++) {
      await nextFrame();
      const current = one.host.querySelector<HTMLElement>('.asi-reader-popover');
      if (current) exitSamples.push(sampleOf(current));
    }
    expect(exitSamples.some((s) => s.translateY > 0.1), `above exit retracts toward positive Y: ${JSON.stringify(exitSamples)}`).toBe(true);
    await settle(200);
    expect(one.host.querySelector('.asi-reader-popover')).toBeNull();
  });

  it('disables transform motion under prefers-reduced-motion: reduce while fading cleanly', async () => {
    await withReducedMotion(async () => {
      const { one, sheet } = await setupBook([{ id: 'h1', rects: UPPER }]);
      clickPoint(sheet, pageCoords(sheet, UPPER));

      const popover = one.host.querySelector<HTMLElement>('.asi-reader-popover');
      if (!popover) throw new Error('no popover');
      const enterSamples: Sample[] = [sampleOf(popover)];
      for (let i = 0; i < 10; i++) {
        await nextFrame();
        enterSamples.push(sampleOf(popover));
      }
      expect(enterSamples.some((s) => s.opacity < 0.95), `reduced enter fades opacity: ${JSON.stringify(enterSamples)}`).toBe(true);
      expect(enterSamples.every((s) => s.transform === 'none'), `no enter transform under reduced motion: ${JSON.stringify(enterSamples)}`).toBe(true);

      await settle(180);
      one.escape();
      const exitSamples: Sample[] = [];
      for (let i = 0; i < 10; i++) {
        const current = one.host.querySelector<HTMLElement>('.asi-reader-popover');
        if (current) exitSamples.push(sampleOf(current));
        await nextFrame();
      }
      expect(exitSamples.some((s) => s.opacity > 0.05 && s.opacity < 0.95), `reduced exit fades opacity: ${JSON.stringify(exitSamples)}`).toBe(true);
      expect(exitSamples.every((s) => s.transform === 'none'), `no exit transform under reduced motion: ${JSON.stringify(exitSamples)}`).toBe(true);

      await settle(180);
      expect(one.host.querySelector('.asi-reader-popover')).toBeNull();
    });
  });

  it('transitions Selection -> Highlight in place without flashing two popovers or re-entering from opacity 0', async () => {
    const { one, sheet } = await setupBook([]);
    await userEvent.hover(sheet);
    await settle(300);
    const span = sheet.querySelector<HTMLElement>('.asi-reader-text__span');
    if (!span?.firstChild) throw new Error('no text span');
    const range = document.createRange();
    range.setStart(span.firstChild, 0);
    range.setEnd(span.firstChild, span.textContent?.length ?? 0);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const spanRect = span.getBoundingClientRect();
    act(() => {
      span.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: spanRect.left + 2, clientY: spanRect.top + 4 }));
    });
    act(() => {
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: spanRect.right - 2, clientY: spanRect.top + 4 }));
    });
    await settle(260);

    const before = sheet.querySelector<HTMLElement>('.asi-reader-popover');
    if (!before) throw new Error('selection popover did not open');
    expect(before.getAttribute('aria-label')).toBe(t('reader.selection.label'));

    const swatch = before.querySelector<HTMLButtonElement>('.asi-reader-popover__color[data-color="yellow"]');
    if (!swatch) throw new Error('no swatch');
    act(() => swatch.click());

    const counts: number[] = [];
    const opacities: number[] = [];
    const sameShell: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      const popovers = [...sheet.querySelectorAll<HTMLElement>('.asi-reader-popover')];
      counts.push(popovers.length);
      sameShell.push(popovers[0] === before);
      if (popovers[0]) opacities.push(sampleOf(popovers[0]).opacity);
      await nextFrame();
    }

    expect(counts.every((count) => count === 1), `never flashes two popovers: ${JSON.stringify(counts)}`).toBe(true);
    expect(sameShell.every(Boolean), 'keeps the same popover shell mounted').toBe(true);
    expect(opacities.every((v) => v > 0.99), `does not re-enter from opacity 0: ${JSON.stringify(opacities)}`).toBe(true);
    expect(before.getAttribute('aria-label')).toBe(t('reader.highlight.label'));
  });

  it('cross-transitions Highlight A -> Highlight B cleanly and keeps useInsideView accurate on frame 0', async () => {
    const { one, sheet } = await setupBook([
      { id: 'a', rects: UPPER },
      { id: 'b', rects: FOOT_RIGHT },
    ]);
    clickPoint(sheet, pageCoords(sheet, UPPER));
    await settle(260);
    const first = one.host.querySelector<HTMLElement>('.asi-reader-popover');
    if (!first) throw new Error('first popover missing');

    clickPoint(sheet, pageCoords(sheet, FOOT_RIGHT));
    const popovers = [...one.host.querySelectorAll<HTMLElement>('.asi-reader-popover')];
    const view = one.host.querySelector('.asi-book-spread');
    if (!view) throw new Error('no spread view');
    expect(popovers.length).toBe(2);
    expect(getComputedStyle(first).pointerEvents).toBe('none');
    const second = popovers.find((el) => el !== first);
    if (!second) throw new Error('second popover missing');
    expect(inside(second, view), 'frame-0 useInsideView keeps entering edge popover inside view').toBe(true);

    await settle(260);
    const remaining = [...one.host.querySelectorAll<HTMLElement>('.asi-reader-popover')];
    expect(remaining).toEqual([second]);
    expect([sampleOf(second).opacity, inside(second, view)]).toEqual([1, true]);
  });
});
