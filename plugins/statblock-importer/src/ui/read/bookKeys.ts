import { t, type MessageKey } from '../../i18n';
import { BUILD_EXTRACTS } from '../../plugin/extracts';

/**
 * Every keyboard binding and pointer gesture the book reader answers to, in one table: `ScanKeys` binds from the
 * scope entries here, tooltips name their keys from here, and `BookCheatSheet` draws its sections from here so the
 * sheet can never name a key the reader does not take nor miss one it does.
 */

export type KeyModifier = 'Mod' | 'Alt' | 'Shift';

/** What a plain letter does to the book in view (`ScanKeys.useAction`): close or stash the view, open another, copy its page's link, bookmark it, search its pages. */
export type BookAction = 'close' | 'stash' | 'duplicate' | 'copyLink' | 'bookmark' | 'findPage';

/** One key combination: modifiers held with `key` (`KeyboardEvent.key`, or empty for a bare modifier with a gesture). */
export interface KeyChord {
  readonly modifiers: readonly KeyModifier[];
  readonly key: string;
}

export type BookKeyGroup = 'pages' | 'navigation' | 'search' | 'zoom' | 'marks' | 'tools' | 'touchUp' | 'window';

export const BOOK_KEY_GROUPS: readonly { readonly id: BookKeyGroup; readonly title: MessageKey }[] = [
  { id: 'pages', title: 'book.keys.group.pages' },
  { id: 'navigation', title: 'book.keys.group.navigation' },
  { id: 'search', title: 'book.keys.group.search' },
  { id: 'zoom', title: 'book.keys.group.zoom' },
  { id: 'marks', title: 'book.keys.group.marks' },
  { id: 'tools', title: 'book.keys.group.tools' },
  { id: 'touchUp', title: 'cut.touchUp' },
  { id: 'window', title: 'book.keys.group.window' },
];

interface EntryBase {
  readonly id: string;
  readonly group: BookKeyGroup;
  readonly label: MessageKey;
  readonly gesture?: MessageKey;
}

/** A binding registered on the book's `ScanKeys` scope and `listenScanKeys`. */
export type ScopeKeyEntry =
  | (EntryBase & { readonly kind: 'step'; readonly chords: readonly KeyChord[]; readonly step: number })
  | (EntryBase & { readonly kind: 'turn'; readonly chords: readonly KeyChord[]; readonly step: number })
  | (EntryBase & { readonly kind: 'history'; readonly chords: readonly KeyChord[]; readonly direction: -1 | 1 })
  | (EntryBase & { readonly kind: 'find'; readonly chords: readonly KeyChord[] })
  | (EntryBase & { readonly kind: 'handout'; readonly chords: readonly KeyChord[] })
  | (EntryBase & { readonly kind: 'action'; readonly chords: readonly KeyChord[]; readonly action: BookAction })
  | (EntryBase & { readonly kind: 'change'; readonly chords: readonly KeyChord[]; readonly direction: -1 | 1 })
  | (EntryBase & { readonly kind: 'help'; readonly chords: readonly KeyChord[] })
  | (EntryBase & { readonly kind: 'escape'; readonly chords: readonly KeyChord[] });

/** A key handled inside a focused sub-control of the reader (search field, page field, page text, highlight note, handout box) or while a figure is touched up. */
export interface ContextKeyEntry extends EntryBase {
  readonly kind: 'context';
  readonly context: 'search' | 'page' | 'pageField' | 'note' | 'handout' | 'touchUp';
  readonly chords: readonly KeyChord[];
}

/** A pointer, wheel or mouse-button gesture with optional held modifier keys. */
export interface GestureEntry extends EntryBase {
  readonly kind: 'gesture';
  readonly chords: readonly KeyChord[];
  readonly gesture: MessageKey;
}

export type BookKeyEntry = ScopeKeyEntry | ContextKeyEntry | GestureEntry;

const chord = (key: string, ...modifiers: KeyModifier[]): KeyChord => ({ modifiers, key });

/** What only a build that extracts statblocks has to take back. */
const EXTRACT_KEYS: readonly BookKeyEntry[] = BUILD_EXTRACTS ? [
  { id: 'undo', kind: 'change', group: 'tools', label: 'book.keys.undo', direction: -1, chords: [chord('z', 'Mod')] },
  { id: 'redo', kind: 'change', group: 'tools', label: 'book.keys.redo', direction: 1, chords: [chord('z', 'Mod', 'Shift')] },
] : [];

export const BOOK_KEYS: readonly BookKeyEntry[] = [
  // Pages
  { id: 'nextPage', kind: 'step', group: 'pages', label: 'book.keys.nextPage', step: 1, chords: [chord('ArrowRight'), chord('ArrowDown'), chord('PageDown')] },
  { id: 'previousPage', kind: 'step', group: 'pages', label: 'book.keys.previousPage', step: -1, chords: [chord('ArrowLeft'), chord('ArrowUp'), chord('PageUp')] },
  { id: 'nextSpread', kind: 'turn', group: 'pages', label: 'book.keys.nextSpread', step: 1, chords: [chord(' ')] },
  { id: 'previousSpread', kind: 'turn', group: 'pages', label: 'book.keys.previousSpread', step: -1, chords: [chord(' ', 'Shift')] },
  { id: 'firstPage', kind: 'step', group: 'pages', label: 'book.keys.firstPage', step: -Infinity, chords: [chord('Home')] },
  { id: 'lastPage', kind: 'step', group: 'pages', label: 'book.keys.lastPage', step: Infinity, chords: [chord('End')] },
  { id: 'wheelTurn', kind: 'gesture', group: 'pages', label: 'book.keys.wheelTurn', chords: [], gesture: 'book.keys.gesture.scroll' },
  { id: 'goToPage', kind: 'context', context: 'pageField', group: 'pages', label: 'book.keys.goToPage', chords: [chord('Enter')], gesture: 'book.keys.gesture.clickPage' },

  // Navigation
  { id: 'back', kind: 'history', group: 'navigation', label: 'book.keys.back', direction: -1, chords: [chord('ArrowLeft', 'Alt')], gesture: 'book.keys.gesture.mouseBack' },
  { id: 'forward', kind: 'history', group: 'navigation', label: 'book.keys.forward', direction: 1, chords: [chord('ArrowRight', 'Alt')], gesture: 'book.keys.gesture.mouseForward' },
  { id: 'otherView', kind: 'gesture', group: 'navigation', label: 'book.keys.otherView', chords: [chord('', 'Mod')], gesture: 'book.keys.gesture.clickOrMiddle' },

  // Search
  { id: 'find', kind: 'find', group: 'search', label: 'book.keys.find', chords: [chord('f', 'Mod')] },
  { id: 'findPage', kind: 'action', action: 'findPage', group: 'search', label: 'book.keys.findPage', chords: [chord('f')] },
  { id: 'findNext', kind: 'context', context: 'search', group: 'search', label: 'book.keys.findNext', chords: [chord('Enter')] },
  { id: 'findPrevious', kind: 'context', context: 'search', group: 'search', label: 'book.keys.findPrevious', chords: [chord('Enter', 'Shift')] },
  { id: 'findWalk', kind: 'context', context: 'search', group: 'search', label: 'book.keys.findWalk', chords: [chord('ArrowUp'), chord('ArrowDown')] },

  // Zoom and layout
  { id: 'zoomPointer', kind: 'gesture', group: 'zoom', label: 'book.keys.zoomPointer', chords: [chord('', 'Mod')], gesture: 'book.keys.gesture.scrollOrPinch' },
  { id: 'pan', kind: 'gesture', group: 'zoom', label: 'book.keys.pan', chords: [], gesture: 'book.keys.gesture.scrollOrDrag' },
  { id: 'panSideways', kind: 'gesture', group: 'zoom', label: 'book.keys.panSideways', chords: [chord('', 'Shift')], gesture: 'book.keys.gesture.scroll' },

  // Highlights and bookmarks
  { id: 'copy', kind: 'context', context: 'page', group: 'marks', label: 'book.keys.copy', chords: [chord('c', 'Mod')] },
  { id: 'bookmark', kind: 'action', action: 'bookmark', group: 'marks', label: 'book.keys.bookmark', chords: [chord('b')] },
  { id: 'copyLink', kind: 'action', action: 'copyLink', group: 'marks', label: 'book.keys.copyLink', chords: [chord('l')] },
  { id: 'highlight', kind: 'gesture', group: 'marks', label: 'book.keys.highlight', chords: [], gesture: 'book.keys.gesture.dragText' },
  { id: 'pageMenu', kind: 'gesture', group: 'marks', label: 'book.keys.pageMenu', chords: [], gesture: 'book.keys.gesture.rightClick' },
  { id: 'dragLink', kind: 'gesture', group: 'marks', label: 'book.keys.dragLink', chords: [], gesture: 'book.keys.gesture.dragLink' },
  { id: 'editNote', kind: 'context', context: 'note', group: 'marks', label: 'book.keys.editNote', chords: [chord('Enter')], gesture: 'book.keys.gesture.onNote' },

  // Tools
  { id: 'handout', kind: 'handout', group: 'tools', label: 'book.keys.handout', chords: [chord('h')] },
  { id: 'showHandout', kind: 'context', context: 'handout', group: 'tools', label: 'book.keys.showHandout', chords: [chord('Enter')], gesture: 'book.keys.gesture.clickOrDrag' },
  { id: 'rollDice', kind: 'gesture', group: 'tools', label: 'book.keys.rollDice', chords: [], gesture: 'book.keys.gesture.clickDice' },
  { id: 'squareCorner', kind: 'gesture', group: 'tools', label: 'book.keys.squareCorner', chords: [chord('', 'Alt')], gesture: 'book.keys.gesture.drag' },
  ...EXTRACT_KEYS,

  // A figure touched up (`TouchUpBar`)
  { id: 'brushSize', kind: 'context', context: 'touchUp', group: 'touchUp', label: 'cut.brushSize', chords: [chord('['), chord(']')] },
  { id: 'brushSwap', kind: 'context', context: 'touchUp', group: 'touchUp', label: 'cut.keys.swap', chords: [chord('', 'Alt')], gesture: 'cut.keys.hold' },
  { id: 'brushUndo', kind: 'context', context: 'touchUp', group: 'touchUp', label: 'cut.undo', chords: [chord('z', 'Mod')] },
  { id: 'brushDone', kind: 'context', context: 'touchUp', group: 'touchUp', label: 'cut.done', chords: [chord('Enter'), chord('Escape')] },

  // Window
  { id: 'help', kind: 'help', group: 'window', label: 'book.keys.help', chords: [chord('?')] },
  { id: 'duplicate', kind: 'action', action: 'duplicate', group: 'window', label: 'book.keys.duplicate', chords: [chord('d')] },
  { id: 'close', kind: 'action', action: 'close', group: 'window', label: 'book.keys.close', chords: [chord('w')] },
  { id: 'stash', kind: 'action', action: 'stash', group: 'window', label: 'book.keys.stash', chords: [chord('m')] },
  { id: 'fullScreen', kind: 'gesture', group: 'window', label: 'book.keys.fullScreen', chords: [], gesture: 'book.keys.gesture.doubleClickBar' },
  { id: 'escape', kind: 'escape', group: 'window', label: 'book.keys.escape', chords: [chord('Escape')] },
];

export function isScopeKey(entry: BookKeyEntry): entry is ScopeKeyEntry {
  return entry.kind !== 'context' && entry.kind !== 'gesture';
}

/** Every binding `ScanKeys` registers on a scope and listens for in a DM screen box. */
export const SCOPE_KEYS: readonly ScopeKeyEntry[] = BOOK_KEYS.filter(isScopeKey);

const MAC_MODIFIERS: Readonly<Record<KeyModifier, string>> = { Mod: 'Cmd', Alt: 'Option', Shift: 'Shift' };
const OTHER_MODIFIERS: Readonly<Record<KeyModifier, string>> = { Mod: 'Ctrl', Alt: 'Alt', Shift: 'Shift' };
const MODIFIER_ORDER: readonly KeyModifier[] = ['Mod', 'Alt', 'Shift'];

const KEY_LABELS: Readonly<Record<string, string>> = {
  ' ': 'Space',
  Escape: 'Esc',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  PageUp: 'Page Up',
  PageDown: 'Page Down',
};

/** One chord as the keycaps printed on the user's keyboard (`Cmd` on macOS, `Ctrl` elsewhere). */
export function chordCaps(keyChord: KeyChord, mac: boolean): string[] {
  const names = mac ? MAC_MODIFIERS : OTHER_MODIFIERS;
  const mods = MODIFIER_ORDER.filter((mod) => keyChord.modifiers.includes(mod)).map((mod) => names[mod]);
  if (!keyChord.key) return mods;
  const key = KEY_LABELS[keyChord.key] ?? (keyChord.key.length === 1 ? keyChord.key.toUpperCase() : keyChord.key);
  return [...mods, key];
}

/** The printed keycap of the binding `id` (`H`, `B`), read from the table so tooltips stay in step with it. */
export function keyCapOf(id: string): string {
  const first = SCOPE_KEYS.find((each) => each.id === id)?.chords[0];
  if (!first) throw new Error(`The book has no key ${id}.`);
  return chordCaps(first, false).join('+');
}

export interface BookCheatSheetRow {
  readonly id: string;
  readonly label: string;
  readonly combos: readonly (readonly string[])[];
  readonly gesture?: string;
}

export interface BookCheatSheetSection {
  readonly id: BookKeyGroup;
  readonly title: string;
  readonly rows: readonly BookCheatSheetRow[];
}

/** Every section of the book's cheat sheet, in group order, with localized labels and platform keycaps. */
export function bookCheatSheetSections(mac: boolean): BookCheatSheetSection[] {
  return BOOK_KEY_GROUPS.map((group) => ({
    id: group.id,
    title: t(group.title),
    rows: BOOK_KEYS.filter((entry) => entry.group === group.id).map((entry) => ({
      id: entry.id,
      label: t(entry.label),
      combos: entry.chords.map((each) => chordCaps(each, mac)),
      ...(entry.gesture ? { gesture: t(entry.gesture) } : {}),
    })),
  })).filter((section) => section.rows.length > 0);
}
