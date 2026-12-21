// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickBookPdf } from '../../src/plugin/bookPdf';
import { pickWatchedCollection, pickWatchedFolder } from '../../src/plugin/folderPicker';
import { showNotice } from '../../src/ui/notice/notices';
import { App, Modal, Notice } from '../mocks/obsidian';
import '../support/obsidianDom';

/**
 * The importer's notices and prompts with Atlas's player window open and counted active by Obsidian, as it is from the
 * moment Atlas opens or restores it: each lands in the GM's main window, and the player window stays active after.
 */

/** A second window, Atlas's player window, which Obsidian now counts active. */
function playerWindowActive(): Window {
  const frame = document.body.appendChild(document.createElement('iframe'));
  const player = frame.contentWindow;
  if (!player) throw new Error('no second window');
  player.document.body.classList.add('atlas-player-window');
  Object.assign(window, { activeWindow: player, activeDocument: player.document });
  return player;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'activeWindow');
  Reflect.deleteProperty(window, 'activeDocument');
  document.body.replaceChildren();
  Notice.shownIn.length = 0;
  Modal.openedIn.length = 0;
  vi.restoreAllMocks();
});

describe('with the player window active', () => {
  it('shows the importer\'s notices in the GM\'s window, and leaves the player window active', () => {
    const player = playerWindowActive();
    showNotice('The PDF could not be added.');
    expect([Notice.shownIn, window.activeWindow === player]).toEqual([[document], true]);
  });

  it('leaves another window the GM made active, a note\'s, to Obsidian', () => {
    const note = playerWindowActive();
    note.document.body.classList.remove('atlas-player-window');
    showNotice('The PDF could not be added.');
    expect(Notice.shownIn).toEqual([note.document]);
  });

  it('opens every picker of the importer in the GM\'s window', () => {
    const player = playerWindowActive();
    const app = new App();
    app.vault = { getFiles: () => [], getAllLoadedFiles: () => [] };
    pickBookPdf(app as never, { sha256: 'a'.repeat(64), title: 'Book' }, { vault: () => undefined, computer: () => undefined });
    pickWatchedFolder(app as never, [], () => undefined, true);
    pickWatchedCollection(app as never, [{ id: 'c1', name: 'Monsters' } as never], null, () => undefined);
    expect([Modal.openedIn, window.activeWindow === player]).toEqual([[document, document, document], true]);
  });
});
