// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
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

const opened = vi.hoisted(() => ({ entries: [] as ContextMenuEntry[] }));
vi.mock('../../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: (entries: ContextMenuEntry[]) => { opened.entries = entries; },
  closeContextMenuGlobal: () => {},
}));

const token = (id: string, fields: Partial<Token> = {}): Token => ({ id, kind: 'token', imagePath: `${id}.png`, x: 0, y: 0, ...fields });

function setup(selectedIds: string[], fields: Record<string, Partial<Token>> = {}) {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, `ring-colour-${Math.random()}`);
  const tokens = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, token(id, fields[id])]));
  store.setState({ persistenceEnabled: false, activeTool: 'select', selectedIds, objects: { ...store.getState().objects, tokens } });
  const controller = new InteractionController({} as Viewport, store, {} as GridSystem, {} as EventEmitter, app as unknown as App);
  const rightClick = (id: string): void => controller.handleViewportTokenPointerDown(
    id, { button: 2, stopPropagation: () => {}, clientX: 40, clientY: 40, global: { x: 0, y: 0 } } as unknown as FederatedPointerEvent,
  );
  const steps = (): number => getHistoryStore(store)!.getState().pastStates.length;
  const own = (id: string): Token => store.getState().objects.tokens[id] as Token;
  return { rightClick, steps, own };
}

/** A choice of the open menu's Ring Color. */
function colour(label: string): Extract<ContextMenuEntry, { type: 'item' }> {
  const ring = opened.entries.find((entry) => entry.type === 'submenu' && entry.label === 'Ring Color');
  if (ring?.type !== 'submenu') throw new Error('no Ring Color');
  const item = (ring.children as ContextMenuEntry[]).find((entry) => entry.type === 'item' && entry.label === label);
  if (item?.type !== 'item') throw new Error(`no ${label}`);
  return item;
}

describe('a token\'s ring in its menu on the map', () => {
  it('is its colour alone: the rest is Edit token\'s', () => {
    const { rightClick } = setup(['a']);
    rightClick('a');
    expect(opened.entries.flatMap((entry) => ('label' in entry && /ring/i.test(String(entry.label)) ? [entry.label] : []))).toEqual(['Ring Color']);
  });

  it('colours the token alone where it is outside the selection', () => {
    const { rightClick, own, steps } = setup(['a', 'b']);
    rightClick('c');
    const before = steps();
    void colour('Blue').onClick();
    expect(steps()).toBe(before + 1);
    expect([own('a').ringColor, own('c').ringColor]).toEqual([undefined, '#086ddd']);
    expect(own('c').look).toBeUndefined();
  });

  it('gives Ring Color a Custom colour from the system picker, for the selection in one undo step', () => {
    const { rightClick, own, steps } = setup(['a', 'b'], { a: { ringColor: '#123456' } });
    rightClick('a');
    const custom = colour('Custom');
    // Its own colour is no preset, so Custom is ticked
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
});
