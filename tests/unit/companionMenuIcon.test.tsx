// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { FederatedPointerEvent } from 'pixi.js';
import type { Viewport } from 'pixi-viewport';
import type { App } from 'obsidian';
import { tokenMenuItems } from '../../src/app/api/extensionPoints';
import type { GridSystem } from '../../src/app/grid/GridSystem';
import { InteractionController } from '../../src/app/pixi/token-renderer/InteractionController';
import type { ContextMenuEntry } from '../../src/app/react/components/context-menu/AtlasContextMenu';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { EventEmitter } from '../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const opened = vi.hoisted(() => ({ entries: [] as ContextMenuEntry[] }));
vi.mock('../../src/app/react/root/ContextMenuContext', () => ({
  openContextMenuGlobal: (entries: ContextMenuEntry[]) => { opened.entries = entries; },
  closeContextMenuGlobal: () => {},
}));

afterEach(() => tokenMenuItems.clear());

/** The token menu's row `label`, as a right-click on a token opens it. */
function rowOf(label: string): Extract<ContextMenuEntry, { type: 'item' }> {
  const { app } = createInMemoryApp();
  const store = createViewAtlasStore(app, `companion-icon-${label}`);
  store.setState({ persistenceEnabled: false, activeTool: 'select', objects: { ...store.getState().objects, tokens: { a: { id: 'a', kind: 'token', imagePath: 'a.png', x: 0, y: 0 } } } });
  const controller = new InteractionController({} as Viewport, store, {} as GridSystem, {} as EventEmitter, app as unknown as App);
  controller.handleViewportTokenPointerDown('a', { button: 2, stopPropagation: () => {}, clientX: 0, clientY: 0, global: { x: 0, y: 0 } } as unknown as FederatedPointerEvent);
  const row = opened.entries.find((entry) => entry.type === 'item' && entry.label === label);
  if (row?.type !== 'item') throw new Error(`no row ${label}`);
  return row;
}

it('draws the icon a plugin gives its row, and none where it gives none', () => {
  tokenMenuItems.add({ title: 'Roll morale', icon: 'flag', onClick: () => undefined });
  tokenMenuItems.add({ title: 'Plain', onClick: () => undefined });
  expect(render(<>{rowOf('Roll morale').leading}</>).container.querySelector('.atlas-ctx-icon')).not.toBeNull();
  expect(rowOf('Plain').leading).toBeUndefined();
});

it('leaves Atlas\' own rows without one', () => {
  expect(rowOf('Duplicate').leading).toBeUndefined();
});
