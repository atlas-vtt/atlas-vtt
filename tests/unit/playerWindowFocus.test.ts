// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ItemView } from 'obsidian';
import { LOCAL_PLAYER_VIEW_TYPE, LocalPlayerView } from '../../src/app/local-player-view';
import { PlayerWindowService } from '../../src/app/services/PlayerWindowService';
import { showNotice } from '../../src/app/ui/notice';
import { obsidianWindows, type Windows } from '../helpers/obsidianWindows';

const SCENE = { tabId: 'tavern', filePath: 'maps/tavern.atlasmap' };

/** A note the GM reads in a window of its own. */
class NoteView extends ItemView {
  getViewType(): string { return 'note'; }
  getDisplayText(): string { return 'Note'; }
}

let windows: Windows;
beforeEach(() => {
  vi.useFakeTimers();
  windows = obsidianWindows({ [LOCAL_PLAYER_VIEW_TYPE]: LocalPlayerView, note: NoteView });
});
afterEach(() => {
  activeWindow = window;
  activeDocument = document;
  document.body.replaceChildren();
  vi.useRealTimers();
});

/** Whether Obsidian's active window, document and leaf are the GM's: `leaf`'s, in the main window. */
function expectGmActive(leaf: ReturnType<Windows['mainLeaf']>): void {
  expect(activeWindow === window, 'the main window is the active one').toBe(true);
  expect(activeDocument === document, 'the main document is the active one').toBe(true);
  expect(windows.activeLeaf()).toBe(leaf);
}

describe('the player window and Obsidian\'s active window', () => {
  it('leaves the GM\'s window and leaf active once Atlas opened it and Electron showed and focused it', async () => {
    const map = windows.mainLeaf();
    const view = await PlayerWindowService.openLeaf(windows.app, SCENE);
    expect(view).toBeInstanceOf(LocalPlayerView);
    windows.focus(view!.containerEl.win);
    // At once: what runs before Obsidian moves the active leaf 100 ms later already finds the GM's window.
    expect(activeWindow === window, 'the main window is the active one at once').toBe(true);
    showNotice('Player view shows The Stable');
    expect(view!.containerEl.doc.querySelector('.notice')).toBeNull();
    expect(document.querySelector('.notice')?.textContent).toBe('Player view shows The Stable');
    await vi.advanceTimersByTimeAsync(200);
    expectGmActive(map);
  });

  it('leaves them so when Obsidian restores it at a start, the focus coming before or after its view opens', async () => {
    for (const focusFirst of [true, false]) {
      const map = windows.mainLeaf();
      const { leaf, win } = windows.popoutLeaf();
      if (focusFirst) windows.focus(win);
      await leaf.setViewState({ type: LOCAL_PLAYER_VIEW_TYPE });
      if (!focusFirst) windows.focus(win);
      expect(activeWindow === window, 'the main window is the active one at once').toBe(true);
      await vi.advanceTimersByTimeAsync(200);
      expectGmActive(map);
    }
  });

  it('gives them back after the GM clicks the player window to move it, and keeps whichever window the GM was in', async () => {
    windows.mainLeaf();
    const notes = windows.popoutLeaf();
    await notes.leaf.setViewState({ type: 'note' });
    const view = await PlayerWindowService.openLeaf(windows.app, SCENE);
    windows.focus(notes.win);
    await vi.advanceTimersByTimeAsync(200);
    expect(windows.activeLeaf()).toBe(notes.leaf);

    windows.focus(view!.containerEl.win);
    await vi.advanceTimersByTimeAsync(200);
    expect(activeWindow === notes.win, 'the notes window is the active one').toBe(true);
    expect(windows.activeLeaf()).toBe(notes.leaf);
  });
});
