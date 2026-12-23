// @vitest-environment jsdom
import { Notice } from '../mocks/obsidian';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtlasPlayerView } from '../../src/atlas/atlasPlayerView';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from '../tokens/tokenBookRig';
import { mountPanel, type MountedPanel } from '../tokens/tokensPanel';
import { standInHandout } from '../support/standInHandout';

/**
 * The show tool in a book's real panel: the box drawn, shown once through Atlas's player view, busy while Atlas works,
 * the tool kept on for the next, which takes the handout's place, a refusal said once, Escape's order, the box gone as
 * the pages turn, and no tool where Atlas has no player view.
 * jsdom draws no pictures: its canvas stands in, writing a PNG's signature (the browser test reads the real picture).
 */

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

beforeEach(() => {
  Notice.shown = [];
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(readonly width: number, readonly height: number) {}
    getContext(): unknown {
      return { drawImage: () => undefined, putImageData: () => undefined };
    }
    // jsdom's Blob reads no bytes back: the blob is its bytes alone.
    convertToBlob(): Promise<Pick<Blob, 'arrayBuffer'>> {
      return Promise.resolve({ arrayBuffer: () => Promise.resolve(new Uint8Array(PNG).buffer) });
    }
  });
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

interface Shown {
  readonly image: ArrayBuffer;
  readonly name: string;
}

/** An Atlas player view that keeps what it was handed, and answers each call as `answer` says. */
function playerView(answer: () => Promise<boolean> = () => Promise.resolve(true), tells = true): AtlasPlayerView & { readonly shown: Shown[]; readonly handouts: ReturnType<typeof standInHandout> } {
  const shown: Shown[] = [];
  const handouts = standInHandout();
  return {
    shown,
    handouts,
    showImage: async (image, name) => {
      shown.push({ image, name });
      const showing = await answer();
      if (showing) handouts.set(true);
      return showing;
    },
    handout: tells ? { shown: handouts.shown, subscribe: handouts.subscribe, takeBack: () => handouts.set(false) } : null,
  };
}

async function opened(view: AtlasPlayerView | null): Promise<MountedPanel> {
  const vault = memoryApp();
  const rig = await openBook({ library: tokenLibrary(), app: vault.app, playerView: view });
  const panel = mountPanel({ job: rig.job, vault });
  await panel.settle();
  return panel;
}

const named = (panel: MountedPanel, label: string): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
const showTool = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`);
const layer = (panel: MountedPanel): Element | null => panel.host.querySelector('.asi-show-layer');
const confirm = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>('.asi-show-area__show');
const dismiss = (panel: MountedPanel): HTMLButtonElement | null => panel.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.show.takeBack')}"]`);
/** The area shown, as the layer marks it: left, top, width and height in hundredths of the page (300 by 400 pixels on screen), rounded. */
function shownMark(panel: MountedPanel): number[] | null {
  const style = panel.host.querySelector<HTMLElement>('.asi-show-shown')?.style;
  return style ? [style.left, style.top, style.width, style.height].map((value) => Math.round(parseFloat(value))) : null;
}

/** A box drawn from `from` to `to` on the tool that is on, and shown. */
async function showBox(panel: MountedPanel, from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  panel.drag(layer(panel), from, to);
  await panel.settle();
  panel.click(confirm(panel));
  await panel.settle();
}

/** The tool on and a box drawn over most of the first page in view (300 by 400 pixels on screen, 600 by 800 points). */
async function boxed(panel: MountedPanel): Promise<void> {
  panel.click(showTool(panel));
  panel.drag(layer(panel), [20, 20], [200, 300]);
  await panel.settle();
}

describe('the show tool', () => {
  it('is offered only where Atlas has a player view', async () => {
    const without = await opened(null);
    expect([showTool(without), without.host.querySelectorAll('.asi-reader-tools button').length]).toEqual([null, 1]);
    without.unmount();
    const withView = await opened(playerView());
    expect(showTool(withView)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('draws no box for a drag shorter than eight pixels, and a box for a longer one, which nothing shows until its button is pressed', async () => {
    const view = playerView();
    const panel = await opened(view);
    panel.click(showTool(panel));
    panel.drag(layer(panel), [20, 20], [27, 200]);
    expect(confirm(panel)).toBeNull();
    panel.drag(layer(panel), [20, 20], [200, 300]);
    await panel.settle();
    expect([confirm(panel)?.textContent, view.shown]).toEqual([t('reader.show.confirm'), []]);
  });

  it('shows the box once, its picture and the book\'s page as its name, busy while Atlas works, and stays on once shown, its button taking the handout back', async () => {
    let done: () => void = () => undefined;
    const view = playerView(() => new Promise<boolean>((resolve) => { done = () => resolve(true); }));
    const panel = await opened(view);
    await boxed(panel);
    // Pressed twice in one frame, before the button can say it is busy, and once more after.
    const button = confirm(panel);
    act(() => {
      button?.click();
      button?.click();
    });
    await panel.settle();
    panel.click(confirm(panel));
    await panel.settle();
    expect([view.shown.length, confirm(panel)?.disabled, confirm(panel)?.getAttribute('aria-busy')]).toEqual([1, true, 'true']);
    expect([[...new Uint8Array(view.shown[0]?.image ?? new ArrayBuffer(0))], view.shown[0]?.name]).toEqual([PNG, t('reader.show.name', { book: 'Deep Dwellers', page: 1 })]);
    done();
    await panel.settle();
    expect([layer(panel) !== null, confirm(panel), showTool(panel), dismiss(panel)?.hasAttribute('data-on'), Notice.shown]).toEqual([true, null, null, true, []]);
  });

  it('takes the handout back by its button, which shows to players again, and follows a handout shown or taken back elsewhere in Atlas', async () => {
    const view = playerView();
    const panel = await opened(view);
    act(() => view.handouts.set(true));
    const whileShown = [showTool(panel), named(panel, t('reader.show.takeBack')) !== null];
    panel.click(named(panel, t('reader.show.takeBack')));
    const afterButton = [view.handouts.shown(), showTool(panel) !== null];
    act(() => view.handouts.set(true));
    act(() => view.handouts.set(false));
    expect([whileShown, afterButton, showTool(panel) !== null, named(panel, t('reader.show.takeBack'))]).toEqual([[null, true], [false, true], true, null]);
  });

  it('stays on once shown on an Atlas that does not tell its handout, its button the tool\'s, and marks nothing', async () => {
    const view = playerView(() => Promise.resolve(true), false);
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    expect([view.shown.length, layer(panel) !== null, confirm(panel), showTool(panel)?.getAttribute('aria-pressed'), dismiss(panel), shownMark(panel)]).toEqual([1, true, null, 'true', null, null]);
  });

  it('shows another in the place of the handout shown, with no dismissing between, and marks the one shown now', async () => {
    const view = playerView();
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    const first = shownMark(panel);
    await showBox(panel, [40, 60], [120, 200]);
    expect([view.shown.length, view.handouts.shown(), layer(panel) !== null, dismiss(panel) !== null, showTool(panel)]).toEqual([2, true, true, true, null]);
    expect([first, shownMark(panel)]).toEqual([[7, 5, 60, 70], [13, 15, 27, 35]]);
  });

  it('takes the handout back by its button and stays on, to show the next', async () => {
    const view = playerView();
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    panel.click(dismiss(panel));
    await panel.settle();
    const after = [view.handouts.shown(), dismiss(panel), showTool(panel)?.getAttribute('aria-pressed'), layer(panel) !== null, shownMark(panel)];
    await showBox(panel, [40, 60], [120, 200]);
    expect([after, view.shown.length, view.handouts.shown()]).toEqual([[false, null, 'true', true, null], 2, true]);
  });

  it('takes the handout back by H as by the button, the tool kept on, and turns the tool off by H once none is shown', async () => {
    const view = playerView();
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    const target = layer(panel);
    const first = [panel.key(target, 'h'), view.handouts.shown(), showTool(panel)?.getAttribute('aria-pressed'), layer(panel) !== null];
    expect([first, panel.key(layer(panel), 'h'), showTool(panel)?.getAttribute('aria-pressed'), layer(panel)]).toEqual([[true, false, 'true', true], true, 'false', null]);
  });

  it('leaves the tool by Escape with the handout still shown', async () => {
    const view = playerView();
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    expect([panel.key(layer(panel), 'Escape'), layer(panel), view.handouts.shown(), dismiss(panel) !== null]).toEqual([true, null, true, true]);
  });

  it('says once that Atlas could not show it, and keeps the box to try again', async () => {
    const view = playerView(() => Promise.reject(new Error('Atlas VTT has unloaded.')));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    expect([Notice.shown, confirm(panel)?.disabled]).toEqual([[t('reader.show.failed')], false]);
  });

  it('keeps the box, ready to be shown again, where Atlas showed the players nothing, and says nothing itself', async () => {
    const view = playerView(() => Promise.resolve(false));
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    expect([view.shown.length, confirm(panel)?.disabled, confirm(panel)?.getAttribute('aria-busy'), Notice.shown]).toEqual([1, false, null, []]);
  });

  it('lets Escape drop the box first, and leave the tool after', async () => {
    const panel = await opened(playerView());
    await boxed(panel);
    const target = layer(panel);
    expect([panel.key(target, 'Escape'), confirm(panel), showTool(panel)?.getAttribute('aria-pressed')]).toEqual([true, null, 'true']);
    expect([panel.key(target, 'Escape'), showTool(panel)?.getAttribute('aria-pressed'), layer(panel)]).toEqual([true, 'false', null]);
  });

  it('drops the box as the pages turn, also once they turn back, and keeps the tool on', async () => {
    const panel = await opened(playerView());
    await boxed(panel);
    panel.click(named(panel, t('book.next')));
    await panel.settle();
    panel.click(named(panel, t('book.previous')));
    await panel.settle();
    expect([confirm(panel), showTool(panel)?.getAttribute('aria-pressed'), layer(panel) !== null]).toEqual([null, 'true', true]);
  });

  it('clears an in-flight show box on page turn and does not resurrect it if the stale request fails', async () => {
    let finish: (shown: boolean) => void = () => undefined;
    const view = playerView(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const panel = await opened(view);
    await boxed(panel);
    panel.click(confirm(panel));
    await panel.settle();
    expect(confirm(panel)?.getAttribute('aria-busy')).toBe('true');

    panel.click(named(panel, t('book.next')));
    await panel.settle();
    expect(confirm(panel)).toBeNull();
    expect(panel.host.querySelector('.asi-book-dim')?.hasAttribute('data-active')).toBe(false);

    await act(async () => {
      finish(false);
      await Promise.resolve();
    });
    await panel.settle();
    expect(confirm(panel)).toBeNull();
  });

  it('preserves isolated picture draws when retrying a clicked picture after failure', async () => {
    let attempt = 0;
    const view = playerView(() => Promise.resolve(++attempt > 1));
    const vault = memoryApp();
    const rig = await openBook({ library: tokenLibrary(), app: vault.app, playerView: view });
    vi.spyOn(rig.job.document, 'imageDraws').mockResolvedValue([
      { kind: 'mask', bbox: [0, 0, 10, 10], visible: null },
      { kind: 'image', bbox: [100, 100, 500, 600], visible: [100, 100, 500, 600] },
    ]);
    const regionSpy = vi.spyOn(rig.job.document, 'regionImage').mockResolvedValue({
      width: 100,
      height: 100,
      bitmap: null,
      rgba: new Uint8ClampedArray(100 * 100 * 4),
    });
    const panel = mountPanel({ job: rig.job, vault });
    await panel.settle();

    panel.click(showTool(panel));
    await panel.settle();
    const target = layer(panel);
    act(() => {
      target?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 150 }));
      target?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 150 }));
    });
    await panel.settle();

    // First attempt returned false, leaving the box ready to retry with draws preserved.
    expect(confirm(panel)).not.toBeNull();
    panel.click(confirm(panel));
    await panel.settle();

    expect(regionSpy).toHaveBeenCalledTimes(2);
    expect(regionSpy.mock.calls[0]?.[3]).toEqual([1]);
    expect(regionSpy.mock.calls[1]?.[3]).toEqual([1]);
  });
});
