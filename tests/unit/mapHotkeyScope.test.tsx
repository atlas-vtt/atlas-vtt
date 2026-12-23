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
  useMapHotkeys({ duplicate }, 'map');
  return <div data-view-id="map"><input id="name" /></div>;
}

beforeEach(() => {
  app = new App();
  duplicate = vi.fn();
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
