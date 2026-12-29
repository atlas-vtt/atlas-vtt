import '../setup/obsidianDom';
import { act, createElement as h } from 'react';
import { cleanup, render } from '@testing-library/react';
import { AnimatePresence } from 'framer-motion';
import { afterEach, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { UndoRedoControls } from '@/app/react/components/UndoRedoControls';
import { canRunMapHotkeys } from '@/app/keyboard/mapHotkeys';
import { HotkeyHelp } from '@/app/keyboard/HotkeyHelp';
import { AssetManagerWindow } from '@/app/packages/components/asset-manager/components/AssetManagerWindow';
import InputModal from '@/app/packages/components/primitives/InputModal';
import { CommandPalette } from '@/app/react/components/CommandPalette';
import { AtlasUIContext } from '@/app/react/root/AtlasUIContext';
import { ContextMenuProvider } from '@/app/react/root/ContextMenuContext';
import { ViewStoreProvider } from '@/app/react/ViewStoreContext';
import { TooltipProvider } from '@/app/packages/components/primitives/tooltip';
import { SettingsService } from '@/app/services/SettingsService';
import { createViewAtlasStore } from '@/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

vi.mock('events', async () => import('eventemitter3'));

function mapTakesUndo(): boolean {
  return canRunMapHotkeys(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ctrlKey: true }), 'map');
}

afterEach(() => {
  cleanup();
  document.body.querySelector('.workspace-leaf')?.remove();
});

it.each(['modal-container', 'prompt', 'suggestion-container', 'atlas-dm-screen-wrapper'])('ignores %s in a hidden tab', (cls) => {
  const map = document.body.createDiv({ cls: 'workspace-leaf mod-active' });
  map.createDiv({ attr: { 'data-view-id': 'map' } });
  const tab = map.createDiv();
  tab.createDiv({ cls });
  expect(mapTakesUndo()).toBe(false);
  tab.style.display = 'none';
  expect(mapTakesUndo()).toBe(true);
});

it.each([
  ['.atlas-asset-manager-modal', (open: boolean) => h(AssetManagerWindow, { isOpen: open, onClose: () => undefined, overlayRef: null, children: null })],
  ['.atlas-modal-overlay', (open: boolean) => h(InputModal, { isOpen: open, onClose: () => undefined, onConfirm: () => undefined, title: 'Name' })],
  ['.atlas-hotkey-help', (open: boolean) => h(AnimatePresence, {}, open && h(HotkeyHelp, { onClose: () => undefined }))],
] as const)('releases undo as %s starts closing', async (selector, dialog) => {
  document.body.createDiv({ cls: 'workspace-leaf mod-active' }).createDiv({ attr: { 'data-view-id': 'map' } });
  const view = render(dialog(true));
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(mapTakesUndo()).toBe(false);
  view.rerender(dialog(false));
  expect(document.querySelector(selector)).not.toBeNull();
  expect(mapTakesUndo()).toBe(true);
});

it('releases undo as the command palette closes', async () => {
  const { app } = createInMemoryApp({ files: {} });
  const settings = new SettingsService(app);
  await settings.initialize();
  settings.completeTutorial('palette');
  const store = createViewAtlasStore(app, 'map');
  store.getState().setPersistenceEnabled(false);
  const palette = (isOpen: boolean) => h(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
    h(ViewStoreProvider, { store, children: h(TooltipProvider, null, h(ContextMenuProvider, null,
      h('div', { className: 'workspace-leaf mod-active' }, h('div', { 'data-view-id': 'map' },
        h(CommandPalette, { isOpen, onClose: () => undefined }))))) }));
  const view = render(palette(true));
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
  expect(mapTakesUndo()).toBe(false);
  view.rerender(palette(false));
  expect(document.querySelector('.atlas-command-palette-overlay')).not.toBeNull();
  expect(mapTakesUndo()).toBe(true);
});

it('undoes and redoes a map edit while a note contains a menu class', async () => {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, 'map');
  store.getState().setPersistenceEnabled(false);
  render(h(AtlasUIContext.Provider, { value: { app, view: null, pixiApp: null, renderer: null } },
    h(ViewStoreProvider, { store, children: h('div', { className: 'workspace-leaf mod-active' },
      h('div', { 'data-view-id': 'map' }, h('canvas', { tabIndex: 0 }), h(UndoRedoControls, { viewId: 'map' })),
      h('div', { className: 'markdown-rendered' }, h('div', { className: 'menu' }))) })));
  const before = store.getState().background;
  act(() => { store.setState({ background: 'maps/cave.png' }); });
  document.querySelector('canvas')!.focus();
  await act(async () => { await userEvent.keyboard('{Control>}z{/Control}'); });
  expect(store.getState().background).toBe(before);
  await act(async () => { await userEvent.keyboard('{Control>}y{/Control}'); });
  expect(store.getState().background).toBe('maps/cave.png');
});
