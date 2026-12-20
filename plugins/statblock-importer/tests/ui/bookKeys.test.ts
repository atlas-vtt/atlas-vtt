// @vitest-environment jsdom
import type { Scope } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { BOOK_KEY_GROUPS, BOOK_KEYS, bookCheatSheetSections, chordCaps, handoutKeyCap, isScopeKey, SCOPE_KEYS, type KeyChord } from '../../src/ui/read/bookKeys';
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
    keys.useHandout(() => { fired.push('handout'); return true; });
    keys.useHelp(() => { fired.push('help'); return true; });
    keys.useEscape(() => { fired.push('escape'); return true; });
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
    const cap = handoutKeyCap();
    expect(cap).toBe('H');
    expect(t('reader.tool.show')).toBe(`Create handout (${cap})`);
    expect(t('reader.show.takeBack')).toBe(`Dismiss handout (${cap})`);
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
