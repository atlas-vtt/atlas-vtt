// @vitest-environment jsdom
import type { Scope } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { BOOK_KEY_GROUPS, BOOK_KEYS, bookCheatSheetSections, chordCaps, isScopeKey, keyCapOf, SCOPE_KEYS, type BookAction, type KeyChord } from '../../src/ui/read/bookKeys';
import { cheatSheetStoreFor } from '../../src/ui/read/cheatSheetState';
import { listenScanKeys, registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';

interface RegisteredBinding {
  readonly modifiers: readonly string[];
  readonly key: string;
  readonly func: (event: KeyboardEvent) => unknown;
}

const bindingSignature = (modifiers: readonly string[], key: string): string => `${[...modifiers].sort().join('+')}|${key}`;

function collectScopeBindings(keys: ScanKeys): { readonly bindings: RegisteredBinding[]; readonly stop: () => void } {
  const bindings: RegisteredBinding[] = [];
  const scope = {
    register: (modifiers: string[], key: string, func: RegisteredBinding['func']) => {
      const entry = { modifiers, key, func };
      bindings.push(entry);
      return entry;
    },
    unregister: (entry: RegisteredBinding) => {
      const at = bindings.indexOf(entry);
      if (at >= 0) bindings.splice(at, 1);
    },
  };
  const stop = registerScanKeys(scope as unknown as Scope, keys);
  return { bindings, stop };
}

function keyEventFor(chord: KeyChord, shiftOverride?: boolean): KeyboardEvent {
  return new KeyboardEvent('keydown', {
    key: chord.key,
    ctrlKey: chord.modifiers.includes('Mod'),
    altKey: chord.modifiers.includes('Alt'),
    shiftKey: shiftOverride ?? chord.modifiers.includes('Shift'),
    bubbles: true,
    cancelable: true,
  });
}

describe('the single source of truth table of book keys', () => {
  it('binds every scope entry in BOOK_KEYS on Scope and registers no binding absent from BOOK_KEYS', () => {
    const keys = new ScanKeys();
    const { bindings, stop } = collectScopeBindings(keys);
    // Activate Escape so the dynamic Escape registration is also verified against the table.
    const unescape = keys.useEscape(() => true);
    const registered = new Set(bindings.map((each) => bindingSignature(each.modifiers, each.key)));
    const expected = new Set<string>();
    for (const entry of SCOPE_KEYS) {
      for (const chord of entry.chords) {
        expected.add(bindingSignature(chord.modifiers, chord.key));
        if (entry.kind === 'help' && !chord.modifiers.includes('Shift')) {
          expected.add(bindingSignature([...chord.modifiers, 'Shift'], chord.key));
        }
      }
    }
    expect([...registered].sort()).toEqual([...expected].sort());
    unescape();
    stop();
  });

  it('handles every scope entry in BOOK_KEYS through listenScanKeys as well', () => {
    const keys = new ScanKeys();
    const fired: string[] = [];
    keys.use((step) => fired.push(`step:${step}`));
    keys.useHistory((dir) => { fired.push(`history:${dir}`); return true; });
    keys.useFind(() => fired.push('find'));
    keys.useChanges((direction) => fired.push(`change:${direction}`));
    keys.useHandout(() => { fired.push('handout'); return true; });
    keys.useHelp(() => { fired.push('help'); return true; });
    keys.useEscape(() => { fired.push('escape'); return true; });
    for (const action of ACTIONS) keys.useAction(action, () => { fired.push(action); return true; });
    const host = document.createElement('div');
    document.body.append(host);
    const stop = listenScanKeys(host, keys);

    for (const entry of SCOPE_KEYS) {
      for (const chord of entry.chords) {
        const before = fired.length;
        const event = keyEventFor(chord);
        host.dispatchEvent(event);
        expect([entry.id, chord.key, event.defaultPrevented, fired.length > before]).toEqual([entry.id, chord.key, true, true]);
      }
    }
    stop();
    host.remove();
  });

  it('marks every non-scope row explicitly as a context key or gesture, and resolves all texts through t()', () => {
    const nonScope = BOOK_KEYS.filter((entry) => !isScopeKey(entry));
    expect(nonScope.length).toBeGreaterThan(0);
    for (const entry of nonScope) {
      expect(['context', 'gesture']).toContain(entry.kind);
      if (entry.kind === 'gesture') expect(entry.gesture).toBeTruthy();
      if (entry.kind === 'context') expect(entry.chords.length).toBeGreaterThan(0);
    }
    const desktop = bookCheatSheetSections(false);
    const mac = bookCheatSheetSections(true);
    expect(desktop.map((section) => section.id)).toEqual(BOOK_KEY_GROUPS.map((group) => group.id));
    expect(desktop.flatMap((section) => section.rows).length).toBe(BOOK_KEYS.length);
    for (const section of desktop) {
      expect(section.title.length).toBeGreaterThan(0);
      for (const row of section.rows) expect(row.label.length).toBeGreaterThan(0);
    }
    const findDesktop = desktop.flatMap((section) => section.rows).find((row) => row.id === 'find');
    const findMac = mac.flatMap((section) => section.rows).find((row) => row.id === 'find');
    expect([findDesktop?.combos, findMac?.combos]).toEqual([[['Ctrl', 'F']], [['Cmd', 'F']]]);
    expect(chordCaps({ modifiers: ['Alt'], key: 'ArrowLeft' }, true)).toEqual(['Option', '←']);
    expect(chordCaps({ modifiers: ['Alt'], key: 'ArrowLeft' }, false)).toEqual(['Alt', '←']);
  });

  it('names the handout key in both handout tooltips', () => {
    const cap = keyCapOf('handout');
    expect(cap).toBe('H');
    expect(t('reader.tool.show')).toBe(`Create handout (${cap})`);
    expect(t('reader.show.takeBack')).toBe(`Dismiss handout (${cap})`);
  });

  it('names M in the stash button\'s tooltip', () => {
    const cap = keyCapOf('stash');
    expect(cap).toBe('M');
    expect(t('panel.stashKey', { key: cap })).toBe(`Stash (${cap})`);
  });

  it('lists W, M, D, L, B and plain F in the cheat sheet, each in its group, F apart from Ctrl+F', () => {
    const rows = bookCheatSheetSections(false).flatMap((section) => section.rows.map((row) => [section.id, row.id, row.combos] as const));
    const of = (id: string): readonly unknown[] | undefined => rows.find((row) => row[1] === id);
    expect([of('close'), of('stash'), of('duplicate'), of('copyLink'), of('bookmark'), of('findPage'), of('find')]).toEqual([
      ['window', 'close', [['W']]],
      ['window', 'stash', [['M']]],
      ['window', 'duplicate', [['D']]],
      ['marks', 'copyLink', [['L']]],
      ['marks', 'bookmark', [['B']]],
      ['search', 'findPage', [['F']]],
      ['search', 'find', [['Ctrl', 'F']]],
    ]);
    expect([keyCapOf('close'), keyCapOf('stash'), keyCapOf('duplicate'), keyCapOf('copyLink'), keyCapOf('bookmark'), keyCapOf('findPage')]).toEqual(['W', 'M', 'D', 'L', 'B', 'F']);
  });
});

const ACTIONS: readonly BookAction[] = ['close', 'stash', 'duplicate', 'copyLink', 'bookmark', 'findPage'];
const LETTERS: Readonly<Record<BookAction, string>> = { close: 'w', stash: 'm', duplicate: 'd', copyLink: 'l', bookmark: 'b', findPage: 'f' };

describe('the letters of the book\'s actions in ScanKeys', () => {
  it('runs each action on its plain letter, upper case too, and takes the key from whatever is under the book', () => {
    const keys = new ScanKeys();
    const fired: string[] = [];
    for (const action of ACTIONS) keys.useAction(action, () => { fired.push(action); return true; });
    const page = document.createElement('div');
    const outside: string[] = [];
    document.body.append(page);
    // A listener of the window, as Atlas's map hears its shortcuts: a key the book used reaches it prevented.
    const map = (event: KeyboardEvent): void => {
      if (!event.defaultPrevented) outside.push(event.key);
    };
    window.addEventListener('keydown', map);
    const stop = listenScanKeys(document.body, keys);
    for (const action of ACTIONS) {
      for (const key of [LETTERS[action], LETTERS[action].toUpperCase()]) {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        page.dispatchEvent(event);
        expect([action, key, event.defaultPrevented]).toEqual([action, key, true]);
      }
    }
    expect(fired).toEqual(ACTIONS.flatMap((action) => [action, action]));
    expect(outside).toEqual([]);
    window.removeEventListener('keydown', map);
    stop();
    document.body.replaceChildren();
  });

  it('ignores the letters in text fields, with Ctrl/Alt/Meta/Shift, in the statblock sheet and while a dialog holds keys', () => {
    const keys = new ScanKeys();
    const fired: string[] = [];
    for (const action of ACTIONS) keys.useAction(action, () => { fired.push(action); return true; });
    const page = document.createElement('div');
    const input = document.createElement('input');
    const search = document.createElement('input');
    search.type = 'search';
    const textarea = document.createElement('textarea');
    const note = document.createElement('div');
    Object.defineProperty(note, 'isContentEditable', { value: true });
    const sheet = document.createElement('div');
    sheet.className = 'asi-book-sheet';
    const inSheet = sheet.appendChild(document.createElement('span'));
    document.body.append(page, input, search, textarea, note, sheet);
    const stop = listenScanKeys(document.body, keys);
    const press = (target: Element, key: string, mods: KeyboardEventInit = {}): boolean => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    for (const key of Object.values(LETTERS)) {
      for (const target of [input, search, textarea, note, inSheet]) expect([key, target.tagName, press(target, key)]).toEqual([key, target.tagName, false]);
      for (const mods of [{ altKey: true }, { metaKey: true }, { shiftKey: true }]) expect([key, mods, press(page, key, mods)]).toEqual([key, mods, false]);
      if (key !== 'f') expect([key, press(page, key, { ctrlKey: true })]).toEqual([key, false]);
    }
    const release = keys.hold();
    for (const key of Object.values(LETTERS)) expect([key, press(page, key)]).toEqual([key, false]);
    release();
    expect(fired).toEqual([]);
    stop();
    document.body.replaceChildren();
  });

  it('leaves a letter whose action did nothing, and one with no action, to go on', () => {
    const keys = new ScanKeys();
    keys.useAction('duplicate', () => false);
    const page = document.createElement('div');
    document.body.append(page);
    const stop = listenScanKeys(document.body, keys);
    const events = ['d', 'w'].map((key) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    for (const event of events) page.dispatchEvent(event);
    expect(events.map((event) => event.defaultPrevented)).toEqual([false, false]);
    stop();
    document.body.replaceChildren();
  });

  it('takes a letter off with the function useAction returned, and clear takes every one off', () => {
    const keys = new ScanKeys();
    let count = 0;
    const off = keys.useAction('bookmark', () => { count++; return true; });
    const event = (): KeyboardEvent => new KeyboardEvent('keydown', { key: 'b' });
    expect(keys.action('bookmark', event())).toBe(true);
    off();
    expect(keys.action('bookmark', event())).toBe(false);
    keys.useAction('bookmark', () => { count++; return true; });
    keys.clear();
    expect([keys.action('bookmark', event()), count]).toEqual([false, 1]);
  });
});

describe('H and ? shortcuts in ScanKeys', () => {
  it('ignores H in text fields, with Ctrl/Alt/Meta/Shift, and while a dialog holds keys', () => {
    const keys = new ScanKeys();
    let count = 0;
    keys.useHandout(() => { count++; return true; });
    const page = document.createElement('div');
    const input = document.createElement('input');
    const textarea = document.createElement('textarea');
    const editable = document.createElement('div');
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    document.body.append(page, input, textarea, editable);
    const stop = listenScanKeys(document.body, keys);

    // Ignored in text fields
    for (const target of [input, textarea, editable]) {
      const event = new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    // Ignored with modifiers
    for (const mods of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true }]) {
      const event = new KeyboardEvent('keydown', { key: 'h', ...mods, bubbles: true, cancelable: true });
      page.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(count).toBe(0);

    // Works when book holds keys
    const plain = new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true });
    page.dispatchEvent(plain);
    expect([plain.defaultPrevented, count]).toEqual([true, 1]);

    // Held by a dialog: ignored until released
    const release = keys.hold();
    const whileHeld = new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true });
    page.dispatchEvent(whileHeld);
    expect([whileHeld.defaultPrevented, count]).toEqual([false, 1]);
    release();
    page.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true, cancelable: true }));
    expect(count).toBe(2);

    stop();
    document.body.replaceChildren();
  });

  it('triggers ? with or without Shift, ignores text fields, and reports whether a dialog holds keys', () => {
    const keys = new ScanKeys();
    const seen: boolean[] = [];
    keys.useHelp((held) => { seen.push(held); return true; });
    const page = document.createElement('div');
    const input = document.createElement('input');
    document.body.append(page, input);
    const stop = listenScanKeys(document.body, keys);

    page.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    page.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: false, bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    page.dispatchEvent(new KeyboardEvent('keydown', { key: '?', ctrlKey: true, bubbles: true, cancelable: true }));
    const release = keys.hold();
    page.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true, cancelable: true }));
    release();

    expect(seen).toEqual([false, false, true]);
    stop();
    document.body.replaceChildren();
  });
});

describe('one cheat sheet per window', () => {
  it('closes the first book\'s sheet when another book in the same window opens its sheet, while another window stays independent', () => {
    const main = cheatSheetStoreFor(document);
    const popoutDoc = document.implementation.createHTMLDocument('popout');
    const popout = cheatSheetStoreFor(popoutDoc);
    const bookA = {};
    const bookB = {};
    const bookPopout = {};

    main.open(bookA);
    popout.open(bookPopout);
    expect([main.getOwner() === bookA, popout.getOwner() === bookPopout]).toEqual([true, true]);

    main.open(bookB);
    expect([main.getOwner() === bookA, main.getOwner() === bookB, popout.getOwner() === bookPopout]).toEqual([false, true, true]);

    main.toggle(bookB);
    expect([main.getOwner(), popout.getOwner() === bookPopout]).toEqual([null, true]);
    popout.close(bookPopout);
  });
});
