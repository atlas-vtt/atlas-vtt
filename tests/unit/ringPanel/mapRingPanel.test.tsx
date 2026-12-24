// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { App } from 'obsidian';
import type { EventEmitter } from '../../../src/app/utils/typedEmitter';
import { InteractionController } from '../../../src/app/pixi/token-renderer/InteractionController';
import type { GridSystem } from '../../../src/app/grid/GridSystem';
import { createViewAtlasStore } from '../../../src/app/storeFactory';
import { getHistoryStore } from '../../../src/app/stores/history';
import type { ContextMenuEntry } from '../../../src/app/react/components/context-menu/AtlasContextMenu';
import type { Token } from '../../../src/app/types';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { RingLibrary } from '../../../src/app/services/rings/RingLibrary';
import { releasePortalHosts } from '../../../src/app/host/portalHost';

const opened = vi.hoisted(() => ({ entries: [] as ContextMenuEntry[] }));
vi.mock('../../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: (entries: ContextMenuEntry[]) => { opened.entries = entries; },
  closeContextMenuGlobal: () => {},
}));

afterEach(() => {
  cleanup();
  releasePortalHosts();
});

const token = (id: string, fields: Partial<Token> = {}): Token => ({ id, kind: 'token', imagePath: `${id}.png`, x: 0, y: 0, ...fields });

function setup(selectedIds: string[], fields: Record<string, Partial<Token>> = {}) {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, `ring-panel-${Math.random()}`);
  const tokens = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, token(id, fields[id])]));
  store.setState({ persistenceEnabled: false, activeTool: 'select', selectedIds, objects: { ...store.getState().objects, tokens } });
  const controller = new InteractionController({} as Viewport, store, {} as GridSystem, {} as EventEmitter, app as unknown as App);
  const rightClick = (id: string): void => controller.handleViewportTokenPointerDown(
    id, { button: 2, stopPropagation: () => {}, clientX: 40, clientY: 40, global: { x: 0, y: 0 } } as unknown as FederatedPointerEvent,
  );
  const steps = (): number => getHistoryStore(store)!.getState().pastStates.length;
  const own = (id: string): Token => store.getState().objects.tokens[id] as Token;
  return { app, store, rightClick, steps, own };
}

function choose(label: string): void {
  const item = opened.entries.find((entry) => entry.type === 'item' && entry.label === label);
  if (item?.type !== 'item') throw new Error(`no "${label}" item`);
  act(() => { void item.onClick(); });
}

describe('the ring panel of tokens on the map', () => {
  it('opens from Ring… for the selection the right-clicked token is in, and changes all of it in one undo step', () => {
    const { rightClick, steps, own } = setup(['a', 'b']);
    rightClick('b');
    choose('Ring…');
    const rings = screen.getByRole('radiogroup', { name: 'Rings' });
    const before = steps();
    act(() => { fireEvent.click(within(rings).getByRole('radio', { name: 'Oak' })); });
    expect(steps()).toBe(before + 1);
    expect([own('a').look, own('b').look, own('c').look]).toEqual([{ ring: 'atlas:oak' }, { ring: 'atlas:oak' }, undefined]);
    // The switch older versions read stays true to the look
    act(() => { fireEvent.click(within(rings).getByRole('radio', { name: 'No ring' })); });
    expect([own('a').showRing, own('b').showRing]).toEqual([false, false]);
    expect(within(rings).getByRole('radio', { name: 'No ring' }).getAttribute('aria-checked')).toBe('true');
  });

  it('opens for the token alone where it is outside the selection, and its colour is the token\'s Ring Color', () => {
    const { rightClick, own, steps } = setup(['a', 'b']);
    rightClick('c');
    choose('Ring…');
    const before = steps();
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Blue' })); });
    expect(steps()).toBe(before + 1);
    expect([own('a').ringColor, own('c').ringColor]).toEqual([undefined, '#086ddd']);
    expect(own('c').look).toBeUndefined();
  });

  it('gives Ring Color a Custom… colour from the system picker, for the selection in one undo step', () => {
    const { rightClick, own, steps } = setup(['a', 'b'], { a: { ringColor: '#123456' } });
    rightClick('a');
    const ring = opened.entries.find((entry) => entry.type === 'submenu' && entry.label === 'Ring Color');
    if (ring?.type !== 'submenu') throw new Error('no Ring Color');
    const custom = (ring.children as ContextMenuEntry[]).find((entry) => entry.type === 'item' && entry.label === 'Custom…');
    if (custom?.type !== 'item') throw new Error('no Custom…');
    // Its own colour is no preset, so Custom… is ticked
    expect(custom.checked).toBe(true);
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
    void custom.onClick();
    const picker = document.querySelector<HTMLInputElement>('input[type="color"]')!;
    expect(picker.value).toBe('#123456');
    const before = steps();
    picker.value = '#2a9d8f';
    picker.dispatchEvent(new Event('change'));
    expect(steps()).toBe(before + 1);
    expect([own('a').ringColor, own('b').ringColor, own('c').ringColor]).toEqual(['#2a9d8f', '#2a9d8f', undefined]);
    expect(document.querySelector('input[type="color"]')).toBeNull();
    click.mockRestore();
  });

  it('lists the vault\'s own rings beside the built-in ones', async () => {
    const { app, rightClick } = setup(['a']);
    const library = RingLibrary.forApp(app);
    await library.load();
    await library.add({ name: 'Embers', picture: 'ring.png', opening: { x: 0, y: 0, radius: 0.7 }, span: 1.2, colouring: 'recolour' }, { 'ring.png': new ArrayBuffer(4) });
    rightClick('a');
    choose('Ring…');
    expect(within(screen.getByRole('radiogroup', { name: 'Rings' })).getByRole('radio', { name: 'Embers' })).toBeTruthy();
    library.destroy();
  });
});
