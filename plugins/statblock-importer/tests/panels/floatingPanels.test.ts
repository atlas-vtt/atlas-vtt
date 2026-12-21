// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PanelPlace } from '../../src/panels/panelPlace';
import { readPanelPrefs } from '../../src/panels/panelPrefs';
import { IDLE_DELAY_MS } from '../../src/panels/usePanelIdle';
import { atlasView, button, layersOver, page, pressEscape, settle, workspaceOf } from './panelHarness';
import { pointer } from './render';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

/** A view whose device left its last panel floating, with a page open on it. */
async function floatingPage(options: Parameters<typeof page>[0] = {}) {
  const { app } = workspaceOf('floating');
  const { stand, host } = await atlasView();
  const layers = layersOver(app, stand);
  const shown = page(options);
  await act(() => layers.open(shown.panel));
  const frame = (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  return { app, host, layers, shown, frame };
}

describe('a floating panel', () => {
  it('leaves the view usable: no modal layer, the host told its mode', async () => {
    const { shown, frame } = await floatingPage();
    expect(frame().getAttribute('aria-modal')).toBe('false');
    expect(shown.host()!.dataset.atlasPanel).toBe('floating');
    expect(shown.handle()!.place).toBe('floating');
    for (const name of ['Stash (M)', 'Full screen', 'Close']) expect(button(frame(), name)).toBeTruthy();
  });

  it('names each of its window buttons by what a press on it does, in the name Obsidian reads too', async () => {
    const { frame } = await floatingPage();
    expect([...frame().querySelectorAll('.asi-panel__buttons button')].map((each) => each.getAttribute('aria-label'))).toEqual(['Stash (M)', 'Full screen', 'Close']);
  });

  it('leaves Escape inside it to the page, and closes on it once full', async () => {
    const { app, shown, frame } = await floatingPage();
    const content = shown.host()!.querySelector('.page-content')!;
    pressEscape(app, content);
    expect(shown.log).toEqual(['mount']);
    act(() => button(frame(), 'Full screen').click());
    expect(shown.host()!.dataset.atlasPanel).toBe('full');
    pressEscape(app, content);
    expect(shown.log).toEqual(['mount', 'close']);
  });

  it('switches to full and back, tells the page, and opens the next panel in the mode left', async () => {
    const { app, shown, frame, layers } = await floatingPage();
    const places: PanelPlace[] = [];
    shown.handle()!.onPlace((place) => places.push(place));
    act(() => button(frame(), 'Full screen').click());
    expect(frame().getAttribute('aria-modal')).toBe('true');
    act(() => button(frame(), 'Exit full screen').click());
    expect(places).toEqual(['full', 'floating']);
    act(() => button(frame(), 'Full screen').click());
    expect(readPanelPrefs(app).mode).toBe('full');
    act(() => button(frame(), 'Close').click());
    const next = page({ key: 'book:2' });
    await act(() => layers.open(next.panel));
    expect(next.host()!.dataset.atlasPanel).toBe('full');
  });

  it('moves by the page\'s drag handle, not by a control in it, and keeps the box for the next open', async () => {
    const { app, shown, frame } = await floatingPage({
      mount: (host) => {
        const bar = host.createDiv({ cls: 'bar' });
        bar.setAttribute('data-atlas-panel-drag', '');
        bar.appendChild(document.createElement('button')).textContent = 'Search';
        bar.createDiv({ cls: 'title', text: 'Bestiary' });
        return () => undefined;
      },
    });
    const host = shown.host()!;
    const start = { left: frame().style.left, top: frame().style.top };
    pointer(host.querySelector('button')!, 'pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: 80, clientY: 50 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: 80, clientY: 50 });
    expect({ left: frame().style.left, top: frame().style.top }).toEqual(start);

    pointer(host.querySelector('.title')!, 'pointerdown', { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    pointer(document, 'pointermove', { pointerId: 2, clientX: 80, clientY: 50 });
    pointer(document, 'pointerup', { pointerId: 2, clientX: 80, clientY: 50 });
    expect(frame().style.left).toBe(`${parseFloat(start.left) + 70}px`);
    expect(frame().style.top).toBe(`${parseFloat(start.top) + 40}px`);
    expect(readPanelPrefs(app).rect).toMatchObject({ x: parseFloat(start.left) + 70, y: parseFloat(start.top) + 40 });
  });

  it('moves by translate once per frame while dragging, keeps short presses as clicks, and commits on release or cancel', async () => {
    const frames: FrameRequestCallback[] = [];
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    try {
      const { app, shown, frame } = await floatingPage({
        mount: (host) => {
          host.createDiv({ cls: 'bar' }).setAttribute('data-atlas-panel-drag', '');
          return () => undefined;
        },
      });
      const bar = shown.host()!.querySelector<HTMLElement>('.bar')!;
      const start = { left: frame().style.left, top: frame().style.top };

      // Under the 3 px threshold: stays a click.
      pointer(bar, 'pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20 });
      pointer(document, 'pointermove', { pointerId: 1, clientX: 22, clientY: 20 });
      pointer(document, 'pointerup', { pointerId: 1, clientX: 22, clientY: 20 });
      expect([frame().classList.contains('is-moving'), readPanelPrefs(app).rect]).toEqual([false, null]);

      // Several pointer moves before one frame coalesce into one translate write and keep left/top and prefs untouched until release.
      pointer(bar, 'pointerdown', { button: 0, pointerId: 2, clientX: 20, clientY: 20 });
      pointer(document, 'pointermove', { pointerId: 2, clientX: 50, clientY: 30 });
      pointer(document, 'pointermove', { pointerId: 2, clientX: 90, clientY: 60 });
      expect(frames).toHaveLength(1);
      expect({ left: frame().style.left, top: frame().style.top, prefs: readPanelPrefs(app).rect }).toEqual({ ...start, prefs: null });
      frames.shift()!(16);
      expect(frame().style.translate).toBe('70px 40px');
      expect(frame().classList.contains('is-moving')).toBe(true);

      // A lost pointer (`pointercancel`) still clears translate and commits where the drag stood.
      pointer(document, 'pointercancel', { pointerId: 2, clientX: 90, clientY: 60 });
      expect(frame().classList.contains('is-moving')).toBe(false);
      expect(frame().style.translate).toBe('');
      expect(frame().style.left).toBe(`${parseFloat(start.left) + 70}px`);
      expect(frame().style.top).toBe(`${parseFloat(start.top) + 40}px`);
      expect(readPanelPrefs(app).rect).toMatchObject({ x: parseFloat(start.left) + 70, y: parseFloat(start.top) + 40 });
    } finally {
      request.mockRestore();
      cancel.mockRestore();
    }
  });

  it('resizes the frame once per frame while holding the host box steady, and commits on release', async () => {
    const frames: FrameRequestCallback[] = [];
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    try {
      const { app, shown, frame } = await floatingPage();
      const host = shown.host()!;
      Object.defineProperty(host, 'offsetWidth', { configurable: true, value: 600 });
      Object.defineProperty(host, 'offsetHeight', { configurable: true, value: 400 });
      const nw = frame().querySelector<HTMLElement>('.asi-panel__edge[data-edge="nw"]')!;
      const start = { left: parseFloat(frame().style.left), top: parseFloat(frame().style.top), width: parseFloat(frame().style.width), height: parseFloat(frame().style.height) };

      pointer(nw, 'pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
      pointer(document, 'pointermove', { pointerId: 1, clientX: 80, clientY: 90 });
      pointer(document, 'pointermove', { pointerId: 1, clientX: 60, clientY: 70 });
      expect(frames).toHaveLength(1);
      expect(frame().dataset.resizing).toBe('nw');
      expect([host.style.width, host.style.height, readPanelPrefs(app).rect]).toEqual(['600px', '400px', null]);

      frames.shift()!(16);
      expect(frame().style.translate).toBe('-40px -30px');
      expect(frame().style.width).toBe(`${start.width + 40}px`);
      expect(frame().style.height).toBe(`${start.height + 30}px`);

      pointer(document, 'pointerup', { pointerId: 1, clientX: 60, clientY: 70 });
      expect(frame().dataset.resizing).toBeUndefined();
      expect([host.style.width, host.style.height, frame().style.translate]).toEqual(['', '', '']);
      expect(frame().style.left).toBe(`${start.left - 40}px`);
      expect(frame().style.top).toBe(`${start.top - 30}px`);
      expect(readPanelPrefs(app).rect).toEqual({ x: start.left - 40, y: start.top - 30, width: start.width + 40, height: start.height + 30 });
    } finally {
      request.mockRestore();
      cancel.mockRestore();
    }
  });

  it('switches between floating and full on a double-click on its drag area', async () => {
    const { shown } = await floatingPage({
      mount: (host) => {
        host.createDiv({ cls: 'bar' }).setAttribute('data-atlas-panel-drag', '');
        return () => undefined;
      },
    });
    act(() => { shown.host()!.querySelector('.bar')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(shown.handle()!.place).toBe('full');
  });
});

describe('a resting panel', () => {
  it('keeps its bars while floating with the pointer away, rests in Zen mode alone, and never while full', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { shown, frame } = await floatingPage();
      act(() => { vi.advanceTimersByTime(IDLE_DELAY_MS * 4); });
      expect([frame().hasAttribute('data-idle'), shown.host()!.hasAttribute('data-atlas-panel-idle')]).toEqual([false, false]);
      act(() => shown.handle()!.setShape({ ratio: 0.75, gap: 0 }));
      act(() => { vi.advanceTimersByTime(IDLE_DELAY_MS); });
      expect(frame().hasAttribute('data-idle')).toBe(true);
      expect(shown.host()!.hasAttribute('data-atlas-panel-idle')).toBe(true);
      act(() => shown.handle()!.setMode('full'));
      act(() => { vi.advanceTimersByTime(IDLE_DELAY_MS); });
      expect(frame().hasAttribute('data-idle')).toBe(false);
      expect(shown.host()!.hasAttribute('data-atlas-panel-idle')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the page switching its mode', () => {
  it('makes a showing panel full and floating again, tells the page, and leaves the next panel\'s mode to the user', async () => {
    const { app, shown } = await floatingPage();
    const places: PanelPlace[] = [];
    shown.handle()!.onPlace((place) => places.push(place));
    act(() => shown.handle()!.setMode('full'));
    expect(shown.host()!.dataset.atlasPanel).toBe('full');
    act(() => shown.handle()!.setMode('floating'));
    expect(places).toEqual(['full', 'floating']);
    act(() => shown.handle()!.setMode('full'));
    expect(readPanelPrefs(app).mode).toBe('floating');
  });

  it('keeps a stashed panel in the stash, coming back in the mode set', async () => {
    const { shown } = await floatingPage();
    act(() => shown.handle()!.stash());
    act(() => shown.handle()!.setMode('full'));
    expect(shown.handle()!.place).toBe('stashed');
    act(() => shown.handle()!.show());
    expect(shown.handle()!.place).toBe('full');
  });
});

describe('the stash', () => {
  it('keeps a stashed page mounted, shows its book, and brings it back in its mode on a press of the stash', async () => {
    const { host, shown, frame } = await floatingPage();
    const places: PanelPlace[] = [];
    shown.handle()!.onPlace((place) => places.push(place));
    act(() => button(frame(), 'Stash (M)').click());
    expect(shown.handle()!.place).toBe('stashed');
    expect(frame().dataset.place).toBe('stashed');
    expect(shown.host()!.isConnected).toBe(true);
    expect(shown.log).toEqual(['mount']);

    const stash = host.querySelector<HTMLElement>('[role="group"][aria-label="Stashed books"]')!;
    act(() => button(stash, 'Book').click());
    expect(shown.handle()!.place).toBe('floating');
    expect(places).toEqual(['stashed', 'floating']);
    await settle();
    expect(host.querySelector('.asi-stash')).toBeNull();
  });

  /** A second panel, stashed after the first: the stash then opens into a column. */
  async function twoStashed() {
    const opened = await floatingPage();
    const other = page({ key: 'book:2', label: () => 'Other' });
    await act(() => opened.layers.open(other.panel));
    act(() => opened.shown.handle()!.stash());
    act(() => other.handle()!.stash());
    const stash = opened.host.querySelector<HTMLElement>('.asi-stash')!;
    return { ...opened, other, stash, heap: button(stash, '2 stashed books') };
  }

  it('closes its open column on Escape without closing anything behind it', async () => {
    const { app, shown, other, heap } = await twoStashed();
    act(() => heap.click());
    expect(heap.getAttribute('aria-expanded')).toBe('true');
    pressEscape(app, heap);
    expect(heap.getAttribute('aria-expanded')).toBe('false');
    expect([shown.log, other.log]).toEqual([['mount'], ['mount']]);
  });

  it('closes a stashed panel from its book in the open column, and only that one', async () => {
    const { shown, other, stash, heap } = await twoStashed();
    act(() => heap.click());
    act(() => button(stash, 'Close Book').click());
    await settle();
    expect([shown.log, other.log]).toEqual([['mount', 'close', 'teardown'], ['mount']]);
  });
});
