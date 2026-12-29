// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App, type Scope } from 'obsidian';
import { AtlasUIContext } from '../../src/app/react/root/AtlasUIContext';
import { useMapHotkeys } from '../../src/app/keyboard/useMapHotkeys';
import { createMapHotkeyScope } from '../../src/app/keyboard/mapHotkeyScope';

let app: App;
let duplicate: ReturnType<typeof vi.fn>;
let undo: ReturnType<typeof vi.fn>;
let redo: ReturnType<typeof vi.fn>;
let deleteParagraph: ReturnType<typeof vi.fn>;
/** The mock's `Scope` answers a key as Obsidian's keymap asks it; Obsidian's typings leave that out. */
type KeyScope = Scope & { handleKey(event: KeyboardEvent): unknown };
let activeScope: KeyScope;

/** Obsidian's keymap: before any other listener it asks the active scope, and prevents the default of a key a handler returns `false` for. */
function obsidianKeymap(event: KeyboardEvent): void {
  if (activeScope.handleKey(event) === false) {
    event.preventDefault();
    event.stopPropagation();
  }
}

function MapView(): React.JSX.Element {
  useMapHotkeys({ duplicate, undo, redo, redoAlt: redo }, 'map');
  return <div data-view-id="map"><input id="name" /></div>;
}

beforeEach(() => {
  app = new App();
  duplicate = vi.fn();
  undo = vi.fn();
  redo = vi.fn();
  // Obsidian's default Mod+D, "Delete paragraph": it runs and prevents the key's default.
  deleteParagraph = vi.fn(() => false);
  app.scope.register(['Mod'], 'D', deleteParagraph);
  activeScope = app.scope as KeyScope;
  window.addEventListener('keydown', obsidianKeymap, true);
  render(<AtlasUIContext.Provider value={{ app } as never}>
    <div className="workspace-leaf mod-active"><MapView /></div>
  </AtlasUIContext.Provider>);
});

afterEach(() => {
  window.removeEventListener('keydown', obsidianKeymap, true);
  cleanup();
  document.body.innerHTML = '';
});

it('without the map view scope Obsidian takes Ctrl+D and the map never duplicates', () => {
  fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });

  expect(deleteParagraph).toHaveBeenCalledTimes(1);
  expect(duplicate).not.toHaveBeenCalled();
});

it('the map view scope claims Ctrl+D from Obsidian, so the map duplicates', () => {
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;

  expect(fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true })).toBe(false);

  expect(duplicate).toHaveBeenCalledTimes(1);
  expect(deleteParagraph).not.toHaveBeenCalled();
});

it('claims Ctrl+D typed on a Cyrillic layout as well', () => {
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;

  fireEvent.keyDown(window, { key: 'в', code: 'KeyD', ctrlKey: true });

  expect(duplicate).toHaveBeenCalledTimes(1);
  expect(deleteParagraph).not.toHaveBeenCalled();
});

it('leaves Ctrl+D to Obsidian while a text field has the key', () => {
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;

  fireEvent.keyDown(document.getElementById('name')!, { key: 'd', code: 'KeyD', ctrlKey: true });

  expect(deleteParagraph).toHaveBeenCalledTimes(1);
  expect(duplicate).not.toHaveBeenCalled();
});

it('leaves Obsidian the keys no map shortcut uses, and Ctrl+D once another view is active', () => {
  const quickSwitcher = vi.fn(() => false);
  app.scope.register(['Mod'], 'O', quickSwitcher);
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;

  fireEvent.keyDown(window, { key: 'o', code: 'KeyO', ctrlKey: true });
  expect(quickSwitcher).toHaveBeenCalledTimes(1);

  document.querySelector('.workspace-leaf')!.classList.remove('mod-active');
  fireEvent.keyDown(window, { key: 'd', code: 'KeyD', ctrlKey: true });
  expect(deleteParagraph).toHaveBeenCalledTimes(1);
  expect(duplicate).not.toHaveBeenCalled();
});

it.each([
  '<div class="markdown-rendered"><div class="menu"></div></div>',
  '<div class="workspace-leaf" hidden><div class="menu"></div></div>',
  '<div class="menu" hidden></div>',
  '<div class="modal-container" hidden></div>',
  '<div hidden><div aria-modal="true"></div></div>',
  '<div class="atlas-ctx-menu" data-state="closed"></div>',
  '<div class="atlas-panel-leaving"><div aria-modal="true"></div></div>',
])('undo and both redo bindings reach the map beside %s', (markup) => {
  const other = vi.fn(() => false);
  app.scope.register(['Mod'], 'Z', other);
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;
  document.body.insertAdjacentHTML('beforeend', markup);
  const panel = document.querySelector('[data-view-id="map"]')!.createEl('button');
  fireEvent.keyDown(panel, { key: 'z', code: 'KeyZ', ctrlKey: true });
  fireEvent.keyDown(panel, { key: 'y', code: 'KeyY', ctrlKey: true });
  fireEvent.keyDown(panel, { key: 'Z', code: 'KeyZ', ctrlKey: true, shiftKey: true });
  expect(undo).toHaveBeenCalledTimes(1);
  expect(redo).toHaveBeenCalledTimes(2);
  expect(other).not.toHaveBeenCalled();
});

it.each([
  '<div class="menu"></div>',
  '<div class="atlas-ctx-menu" data-state="open"></div>',
  '<div class="modal-container"></div>',
  '<div role="dialog" aria-modal="true"></div>',
  '<div class="prompt"></div>',
  '<div class="suggestion-container"></div>',
])('leaves undo to an open overlay even after a hidden one (%s)', (markup) => {
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;
  document.body.insertAdjacentHTML('beforeend', '<div class="menu" hidden></div>' + markup);
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true });
  expect(undo).not.toHaveBeenCalled();
});

it('leaves undo to a text field and to a modal plugin covering the map', () => {
  activeScope = createMapHotkeyScope(app, 'map') as KeyScope;
  fireEvent.keyDown(document.getElementById('name')!, { key: 'z', code: 'KeyZ', ctrlKey: true });
  document.querySelector('[data-view-id="map"]')!.setAttribute('inert', '');
  fireEvent.keyDown(window, { key: 'z', code: 'KeyZ', ctrlKey: true });
  expect(undo).not.toHaveBeenCalled();
});
