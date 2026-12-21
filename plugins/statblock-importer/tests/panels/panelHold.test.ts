// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PanelHandle } from '../../src/panels/LayerPanel';
import type { PanelMode } from '../../src/panels/panelPlace';
import { atlasView, button, layersOver, page, pressEscape, workspaceOf } from './panelHarness';
import { pointer } from './render';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

/** `count` holds taken on `handle` as a page takes them, in an effect. */
function held(handle: PanelHandle, count: number): (() => void)[] {
  const releases: (() => void)[] = [];
  act(() => { for (let index = 0; index < count; index++) releases.push(handle.hold()); });
  return releases;
}

const BUTTONS = { floating: ['Stash (M)', 'Full screen', 'Close (W)'], full: ['Stash (M)', 'Exit full screen', 'Close (W)'] } as const;

/** A page left `mode` with a drag handle in it, over a view whose device left its last panel so. */
async function heldPage(mode: PanelMode) {
  const { app } = workspaceOf(mode);
  const { stand } = await atlasView();
  const layers = layersOver(app, stand);
  const shown = page({
    mount: (host) => {
      host.createDiv({ cls: 'bar', text: 'Bestiary' }).setAttribute('data-atlas-panel-drag', '');
      return () => undefined;
    },
  });
  await act(() => layers.open(shown.panel));
  const frame = (): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  const handle = shown.handle()!;
  /** What the user can still do to it: its buttons that take a press, its edges, and where it stands. */
  const state = () => ({
    pressable: BUTTONS[mode].filter((name) => !button(frame(), name).disabled),
    edges: frame().querySelectorAll('.asi-panel__edge').length,
    place: frame().dataset.place,
    box: [frame().style.left, frame().style.top],
  });
  return { app, layers, shown, frame, handle, state };
}

describe.each(['floating', 'full'] as const)('a %s panel its page holds', (mode) => {
  it('takes no press on its buttons, keeps its place through a double-click of its bar, and lets go once every hold is let go', async () => {
    const { shown, frame, handle, state } = await heldPage(mode);
    const free = state();
    const [first, second] = held(handle, 2);
    expect(state()).toEqual({ ...free, pressable: [], edges: 0 });
    act(() => { shown.host()!.querySelector('.bar')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });
    expect(frame().dataset.place).toBe(mode);
    act(() => { first!(); first!(); });
    expect(state().pressable).toEqual([]);
    act(() => second!());
    expect(state()).toEqual(free);
    act(() => button(frame(), BUTTONS[mode][1]).click());
    expect(frame().dataset.place).toBe(mode === 'full' ? 'floating' : 'full');
  });
});

describe('a held panel', () => {
  it('closes on no Escape while full, and on the next one once let go', async () => {
    const { app, shown, handle } = await heldPage('full');
    const [release] = held(handle, 1);
    pressEscape(app, document.body);
    pressEscape(app, shown.host()!);
    expect([shown.log, handle.place]).toEqual([[], 'full']);
    act(() => release!());
    pressEscape(app, document.body);
    expect(shown.log).toEqual(['close']);
  });

  it('stays where it floats when its bar is dragged', async () => {
    const { shown, handle, state } = await heldPage('floating');
    const before = state().box;
    act(() => { handle.hold(); });
    const bar = shown.host()!.querySelector('.bar')!;
    pointer(bar, 'pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    pointer(document, 'pointermove', { pointerId: 1, clientX: 90, clientY: 60 });
    pointer(document, 'pointerup', { pointerId: 1, clientX: 90, clientY: 60 });
    expect(state().box).toEqual(before);
  });

  it('is still closed by whoever holds its handle, the importer going included', async () => {
    const { shown, handle, layers } = await heldPage('full');
    act(() => { handle.hold(); });
    act(() => handle.close());
    expect(shown.log).toEqual(['close']);
    const other = page({ key: 'book:2' });
    await act(() => layers.open(other.panel));
    act(() => { other.handle()!.hold(); });
    act(() => layers.release());
    expect(other.log).toEqual(['mount', 'close', 'teardown']);
  });
});
