import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import type { ViewAtlasStore } from '../storeFactory';
import type { NotePin } from '../types';
import { t } from '../i18n';
import { linksReadableNote } from '../tools/pinNoteLink';
import { linkedMapPath } from '../services/sceneLinks';
import { pinBookPage } from '../types/pinLinkTypes';

/**
 * The pin menu's "Reveal to players". A pin that links a note lets players read it once they find it,
 * off until the GM turns it on. A pin that links a scene is an entrance players may take from the
 * world map, on until the GM hides it (`gmOnly`), so campaigns made before the switch keep theirs.
 * None for a pin that links a folder of encounters or a book's page (GM-only).
 */
export function readablePinEntry(store: ViewAtlasStore, pin: NotePin): ContextMenuEntry | null {
  if (pinBookPage(pin) !== null) return null;
  if (linkedMapPath(pin.notePath) !== null) {
    const shown = pin.gmOnly !== true;
    return {
      type: 'item',
      label: t('pinMenu.readable'),
      icon: 'door-open',
      checked: shown,
      onClick: () => store.getState().patchObject('pins', pin.id, { gmOnly: shown ? true : undefined }),
    };
  }
  if (!linksReadableNote(pin)) return null;
  const readable = pin.readable === true;
  return {
    type: 'item',
    label: t('pinMenu.readable'),
    icon: 'book-open',
    checked: readable,
    onClick: () => store.getState().patchObject('pins', pin.id, { readable: readable ? undefined : true }),
  };
}

/**
 * The pin menu's "Locked": players see the pin of a scene on their Map screen and cannot enter it, off
 * until the GM closes it. None for a pin that links no scene, or one players are not shown at all.
 */
export function lockedPinEntry(store: ViewAtlasStore, pin: NotePin): ContextMenuEntry | null {
  if (pin.gmOnly === true || pinBookPage(pin) !== null || linkedMapPath(pin.notePath) === null) return null;
  const locked = pin.locked === true;
  return {
    type: 'item',
    label: t('pinMenu.locked'),
    icon: 'lock',
    checked: locked,
    onClick: () => store.getState().patchObject('pins', pin.id, { locked: locked ? undefined : true }),
  };
}
