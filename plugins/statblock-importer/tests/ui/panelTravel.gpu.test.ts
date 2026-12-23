import React from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { BookSessions } from '../../src/book/BookSessions';
import { ImporterSettings } from '../../src/plugin/importerSettings';
import { PlaceInbox } from '../../src/read/placeInbox';
import { PortalRoot } from '../../src/ui/common/PortalRoot';
import { BookShell } from '../../src/ui/panel/BookShell';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { atlasSource, memoryLastSystem, storeOn, TEXTS } from '../scanJob/scanJobFixtures';
import { atlasWith, memoryAdapter, memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { nextFrame, stage, type Stage } from '../support/flightStage';
import { panelOf } from '../support/panelStandIn';
import { pageWorkers, THEMES } from '../support/toolBook';
import { bookPages } from './pageTurnScene';

/**
 * A book's panel switched between floating and the whole view, in the real panel layer, frame by frame: the picture of
 * its pages travels from where they were to where they are drawn at the new size, with no frame where the book is not
 * shown, no jump at either end, only `transform` and `opacity` animated, and nothing left of the picture after it;
 * double-clicking the header uses the same travel; focus stays with the book; side panels, tools, Zen mode and narrow
 * single-page layouts travel cleanly; interruptions (double toggle, settle-phase double toggle, stash, close) end clean;
 * reduced motion switches in one frame.
 */

type Box = readonly [number, number, number, number];
interface Seen {
  readonly picture: boolean;
  readonly pictured: Box | null;
  readonly real: Box | null;
  readonly shown: number;
  readonly mode: string | undefined;
}

const boxOf = (element: Element | null): Box | null => {
  if (!element) return null;
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left, top, width, height];
};
const near = (a: Box | null, b: Box | null, by = 1): boolean => !!a && !!b && a.every((value, index) => Math.abs(value - b[index]!) <= by);
const frame = (): HTMLElement | null => document.querySelector<HTMLElement>('.asi-panels > .asi-panel');

function see(): Seen {
  const real = frame();
  return {
    picture: document.querySelector('.asi-panel-travel') !== null,
    pictured: boxOf(document.querySelector('.asi-panel-travel .asi-book-spread__pages')),
    real: boxOf(real?.querySelector('.asi-book-spread__pages') ?? null),
    shown: real ? Number(getComputedStyle(real).opacity) : 0,
    mode: real?.dataset.mode,
  };
}

async function settle(ms: number): Promise<void> {
  await new Promise((done) => setTimeout(done, ms));
  await nextFrame();
}

async function openBook(rect = { x: 300, y: 160, width: 760, height: 520 }, layout: 'single' | 'spread' = 'spread'): Promise<Stage> {
  const at = stage(rect, false);
  at.layer.open(at.readerBook('book', at.covers.light, { layout, page: 3, bitmaps: await bookPages(12) }));
  await settle(900);
  return at;
}

/** Opens the real `BookShell` inside the real `PanelLayer` so Zen mode, sidebars, tools and worker redraws run live. */
async function openRealBook({ rect = { x: 260, y: 120, width: 980, height: 640 }, bookOnly = false, layout = 'spread' as 'single' | 'spread' } = {}): Promise<{ at: Stage; renders: number[]; dispose: () => Promise<void> }> {
  const at = stage(rect, false);
  document.body.style.cssText = `${THEMES.dark} margin: 0;`;
  const renders: number[] = [];
  const workers = await pageWorkers(renders, [], 0, [{ title: 'Chapter One', page: 0, top: null, children: [] }]);
  const vault = memoryApp();
  const sha = 'a'.repeat(64);
  const sessions = new BookSessions({
    app: vault.app, workers, ...TEXTS, books: storeOn(memoryAdapter()),
    atlas: atlasSource(atlasWith({ tokens: tokenLibrary() }), { app: vault.app }),
    stampOf: () => null, unopened: () => undefined, lastSystem: memoryLastSystem(), extracts: false,
  });
  const job = await sessions.probe('Field Guide.pdf', { kind: 'vault', path: 'Books/Field Guide.pdf' }, () => Promise.resolve(new TextEncoder().encode(sha).buffer as ArrayBuffer), sha);
  if (!job) throw new Error('book did not open');
  job.reader.edit({ type: 'view', page: 3 });
  job.reader.edit({ type: 'layout', layout });
  if (bookOnly) job.reader.edit({ type: 'zen', zen: true });
  const settings = new ImporterSettings({ loadData: () => Promise.resolve({}), saveData: () => Promise.resolve() });
  await settings.load();
  const [keys, inbox] = [new ScanKeys(), new PlaceInbox()];
  at.layer.open({
    key: sha, label: () => 'Field Guide', cover: () => at.covers.light, onClose: () => undefined,
    mount: (into, panel) => {
      into.classList.add('asi-importer', 'asi-view');
      const root = createRoot(into);
      const value = panelOf(job, { app: vault.app, settings, keys, setShape: (s) => panel.setShape(s), widen: (b, f) => panel.widen(b, f), canWiden: (b, f) => panel.canWiden(b, f), hold: () => panel.hold() });
      root.render(React.createElement(PortalRoot, { host: into, children: React.createElement(PanelProvider, { value, children: React.createElement(BookShell, { inbox }) }) }));
      return () => root.unmount();
    },
  });
  await settle(900);
  return { at, renders, dispose: () => sessions.dispose() };
}

const press = (label: RegExp): void => {
  const button = [...document.querySelectorAll<HTMLButtonElement>('.asi-panel__buttons button')].find((each) => label.test(each.getAttribute('aria-label') ?? ''));
  if (!button) throw new Error(`no button ${label}`);
  button.click();
};

async function watch(frames: number): Promise<Seen[]> {
  const seen: Seen[] = [];
  for (let count = 0; count < frames; count++) {
    await nextFrame();
    seen.push(see());
  }
  return seen;
}

/** Collects every CSS property animated across `.asi-panel-travel` and `.asi-panel` animations. */
function animatedProperties(): string[] {
  const props = new Set<string>();
  for (const element of document.querySelectorAll('.asi-panel-travel, .asi-panel-travel *, .asi-panel')) {
    for (const animation of element.getAnimations()) {
      if (!(animation.effect instanceof KeyframeEffect)) continue;
      for (const frame of animation.effect.getKeyframes()) {
        for (const key of Object.keys(frame)) {
          if (!['offset', 'computedOffset', 'easing', 'composite'].includes(key)) props.add(key);
        }
      }
    }
  }
  return [...props].sort();
}

beforeAll(async () => {
  await page.viewport(1500, 1000);
});
afterEach(() => document.body.replaceChildren());

describe('a book\'s panel switched between floating and the whole view', () => {
  for (const [name, label, mode] of [['to the whole view', /^Full/, 'full'], ['back to floating', /^Exit full/, 'floating']] as const) {
    it(`travels ${name} with its pages shown in every frame, only transform/opacity animated, keeping focus`, async () => {
      await openBook();
      if (mode === 'floating') {
        press(/^Full/);
        await settle(900);
      }
      const before = see();
      press(label);
      const animated = new Set<string>();
      const seen: Seen[] = [];
      for (let count = 0; count < 50; count++) {
        await nextFrame();
        for (const prop of animatedProperties()) animated.add(prop);
        seen.push(see());
      }
      const moving = seen.filter((each) => each.picture);
      expect(moving.length, 'frames of the travel').toBeGreaterThan(10);
      expect(near(moving[0]!.pictured, before.real), `the picture's pages ${moving[0]!.pictured} set out from the pages ${before.real}`).toBe(true);
      const blank = seen.filter((each) => !(each.picture && each.pictured) && each.shown < 0.99);
      expect(blank, 'a frame where neither the picture nor the panel shows the book').toEqual([]);
      const last = moving.at(-1)!;
      const after = seen.at(-1)!;
      expect(after.mode).toBe(mode);
      expect(after.picture, 'the picture is gone').toBe(false);
      expect(near(last.pictured, after.real), `the picture's pages end ${last.pictured} where the panel's are ${after.real}`).toBe(true);
      const middle = moving[Math.floor(moving.length / 3)]!.pictured!;
      const [from, to] = [before.real!, after.real!];
      expect(Math.abs(middle[2] / middle[3] - from[2] / from[3]), 'the pages keep their shape').toBeLessThan(0.01);
      expect((middle[2] - from[2]) * (to[2] - middle[2]), 'the pages\' width is between its two ends').toBeGreaterThan(0);
      expect(frame()!.hasAttribute('data-travel')).toBe(false);
      expect([...animated].every((prop) => prop === 'transform' || prop === 'opacity'), `animated ${[...animated]}`).toBe(true);
      expect(frame()!.contains(document.activeElement), 'focus stays with the book').toBe(true);
    });
  }

  it('uses the same travel motion when double-clicking the header', async () => {
    await openBook();
    const header = document.querySelector<HTMLElement>('.asi-book-header')!;
    header.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const seen = await watch(50);
    expect(seen.filter((each) => each.picture).length).toBeGreaterThan(10);
    expect(seen.at(-1)!.mode).toBe('full');
    expect(seen.at(-1)!.picture).toBe(false);
  });

  it('travels cleanly from Zen mode to full size and back without clipping the growing pages, redrawing once per size', async () => {
    const book = await openRealBook({ bookOnly: true });
    try {
      expect(frame()!.hasAttribute('data-shaped')).toBe(true);
      const beforeRenders = book.renders.length;
      const before = see();
      press(/^Full/);
      await nextFrame();
      const pictureShell = document.querySelector<HTMLElement>('.asi-panel-travel .asi-book-shell');
      expect(pictureShell && getComputedStyle(pictureShell).clipPath, 'Zen clip-path is lifted on the picture').toBe('none');
      const toFull = await watch(50);
      expect(toFull.at(-1)!.mode).toBe('full');
      expect(toFull.at(-1)!.picture).toBe(false);
      expect(frame()!.hasAttribute('data-shaped')).toBe(false);
      const fullRenders = book.renders.slice(beforeRenders);
      const countOf = (list: readonly number[], pageIndex: number): number => list.filter((each) => each === pageIndex).length;
      // Page 3 opens spread [3, 4] (cover is page 0 alone on the right): each shown page redraws once for full size.
      expect([countOf(fullRenders, 3), countOf(fullRenders, 4)], `spread pages redrawn once for full size: ${JSON.stringify(fullRenders)}`).toEqual([1, 1]);

      const midRenders = book.renders.length;
      press(/^Exit full/);
      const backZen = await watch(50);
      expect(backZen.filter((each) => each.picture).length).toBeGreaterThan(10);
      expect(backZen.at(-1)!.mode).toBe('floating');
      expect(backZen.at(-1)!.picture).toBe(false);
      expect(frame()!.hasAttribute('data-shaped')).toBe(true);
      expect(near(backZen.at(-1)!.real, before.real, 2)).toBe(true);
      const zenRenders = book.renders.slice(midRenders);
      expect(Math.max(countOf(zenRenders, 3), countOf(zenRenders, 4)), `returning to Zen: ${JSON.stringify(zenRenders)}`).toBeLessThanOrEqual(1);
    } finally {
      await book.dispose();
    }
  });

  it('travels cleanly with the side panel open and from a narrow single-page floating panel to a wide full spread', async () => {
    const book = await openRealBook({ rect: { x: 200, y: 140, width: 620, height: 520 }, layout: 'spread' });
    try {
      // Narrow floating shows 1 page; open the contents side panel too.
      document.querySelector<HTMLButtonElement>('button[aria-label="Contents"]')?.click();
      await settle(250);
      press(/^Full/);
      const seen = await watch(50);
      const moving = seen.filter((each) => each.picture);
      expect(moving.length).toBeGreaterThan(10);
      // Pages never overflow the viewport height while switching 1-page -> 2-page.
      const overflowed = moving.filter((each) => each.pictured && each.pictured[3] > 1000);
      expect(overflowed).toEqual([]);
      expect(seen.at(-1)!.mode).toBe('full');
      expect(seen.at(-1)!.picture).toBe(false);
    } finally {
      await book.dispose();
    }
  });

  it('switched back mid-way or during settle, ends floating with nothing stale', async () => {
    await openBook();
    const before = see();
    press(/^Full/);
    await watch(8);
    const turned = see();
    press(/^Exit full/);
    const seen = await watch(50);
    expect(seen.filter((each) => each.picture).length, 'the second way').toBeGreaterThan(5);
    expect(turned.pictured && seen[0]!.pictured && near(seen[0]!.pictured, turned.pictured, 40)).toBe(true);
    expect([seen.at(-1)!.mode, seen.at(-1)!.picture, near(seen.at(-1)!.real, before.real)]).toEqual(['floating', false, true]);

    // Rapid double toggle within 1 frame (while settle is still running).
    press(/^Full/);
    await nextFrame();
    press(/^Exit full/);
    const rapid = await watch(50);
    expect([rapid.at(-1)!.mode, rapid.at(-1)!.picture, near(rapid.at(-1)!.real, before.real)]).toEqual(['floating', false, true]);
  });

  it('stashed on its way, drops the travel cleanly with no stale picture', async () => {
    await openBook();
    press(/^Full/);
    await watch(6);
    press(/^Stash|^Minimise|^Minimize/);
    await settle(700);
    expect(document.querySelector('.asi-panel-travel')).toBeNull();
    expect(frame()?.dataset.place).toBe('stashed');
  });

  it('closed on its way, freezes and fades out and leaves nothing in the layer', async () => {
    const at = await openBook();
    press(/^Full/);
    await watch(6);
    press(/^Close/);
    await nextFrame();
    expect(frame()?.inert, 'the closed panel takes nothing from the next frame on').toBe(true);
    await settle(700);
    expect(document.querySelector('.asi-panel-travel, .asi-panel')).toBeNull();
    expect(at.layer.element.isConnected, 'the layer went with its last panel').toBe(false);
  });

  it('switches in one frame under reduced motion', async () => {
    const asked = window.matchMedia.bind(window);
    const reduced = (query: string): MediaQueryList => ({ matches: true, media: query, onchange: null, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false });
    window.matchMedia = (query: string): MediaQueryList => (query.includes('reduce') ? reduced(query) : asked(query));
    try {
      await openBook();
      press(/^Full/);
      const seen = await watch(6);
      expect(seen.some((each) => each.picture), 'a picture travelled').toBe(false);
      expect(seen[0]!.mode).toBe('full');
    } finally {
      window.matchMedia = asked;
    }
  });
});
