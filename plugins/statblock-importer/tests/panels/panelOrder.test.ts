// @vitest-environment jsdom
import { act } from 'react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import { layerDepths } from '../../src/panels/PanelLayerView';
import type { LayerPlace, PanelMode, PanelRecord } from '../../src/panels/panelPlace';
import { atlasView, button, layersOver, page, workspaceOf } from './panelHarness';
import { pointer } from './render';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

/** Two books' panels over one view: the first opened in `first`, the second in `second`. */
async function twoPanels(first: PanelMode, second: PanelMode) {
  const { app } = workspaceOf(first);
  const { stand } = await atlasView();
  const layers = layersOver(app, stand);
  const a = page({ key: 'book:a' });
  const b = page({ key: 'book:b' });
  await act(() => layers.open(a.panel));
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: second, rect: null });
  await act(() => layers.open(b.panel));
  const frame = (shown: typeof a): HTMLElement => shown.host()!.closest<HTMLElement>('.asi-panel')!;
  // The panel in front, by the depth the layer gave each.
  const front = (): string => (Number(frame(a).style.zIndex) > Number(frame(b).style.zIndex) ? 'a' : 'b');
  return { a, b, frame, front };
}

describe('the order panels lie in', () => {
  it('puts the panel opened last in front, a floating one over a full one', async () => {
    const { a, b, frame, front } = await twoPanels('full', 'floating');
    expect([frame(a).dataset.place, frame(b).dataset.place, front()]).toEqual(['full', 'floating', 'b']);
    pointer(a.host()!, 'pointerdown', { button: 0 });
    expect(front()).toBe('a');
    pointer(b.host()!, 'pointerdown', { button: 0 });
    expect(front()).toBe('b');
  });

  it('opens a panel floating, in front, while another stands full over the view, though the last panel was left full', async () => {
    const { a, b, frame, front } = await twoPanels('full', 'full');
    expect([frame(a).dataset.place, frame(b).dataset.place, front()]).toEqual(['full', 'floating', 'b']);
  });

  it('keeps a full panel that leaves full screen in front of another full one', async () => {
    const { a, b, frame, front } = await twoPanels('full', 'full');
    act(() => button(frame(b), 'Full screen').click());
    expect([frame(b).dataset.place, front()]).toEqual(['full', 'b']);
    act(() => button(frame(b), 'Exit full screen').click());
    expect([frame(a).dataset.place, frame(b).dataset.place, front()]).toEqual(['full', 'floating', 'b']);
  });

  it('brings a floating panel shown again in front of a full one', async () => {
    const { a, b, front } = await twoPanels('floating', 'full');
    expect(front()).toBe('b');
    act(() => a.handle()!.show());
    expect(front()).toBe('a');
  });

  it('keeps the stash under the front full panel, which covers the view, and over every panel where none is full', () => {
    const record = (id: number, place: LayerPlace, z: number): PanelRecord => ({ id, key: `book:${id}`, label: 'Book', cover: null, mode: place === 'full' ? 'full' : 'floating', place, rect: { x: 0, y: 0, width: 480, height: 360 }, z, stashedAt: 0, busy: false });
    const order = (panels: PanelRecord[]): string[] => {
      const depths = layerDepths(panels);
      const shown = panels.filter((panel) => panel.place !== 'stashed').map((panel) => ({ name: String(panel.id), depth: depths.panels.get(panel.id) ?? 0 }));
      return [...shown, { name: 'stash', depth: depths.stash }].sort((a, b) => a.depth - b.depth).map((each) => each.name);
    };
    expect(order([record(1, 'floating', 3), record(2, 'floating', 1), record(3, 'stashed', 2)])).toEqual(['2', '1', 'stash']);
    expect(order([record(1, 'full', 1), record(2, 'floating', 2), record(3, 'full', 3), record(4, 'floating', 4)])).toEqual(['1', '2', 'stash', '3', '4']);
  });
});
