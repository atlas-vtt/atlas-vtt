// @vitest-environment jsdom
import type { Scope } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { listenScanKeys, registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';

interface Binding {
  readonly modifiers: readonly string[];
  readonly key: string;
  readonly func: (event: KeyboardEvent) => unknown;
}

/** The tab's scope as far as the keys use it: what was registered on it. */
function scopeOf(keys: ScanKeys): Binding[] {
  const bindings: Binding[] = [];
  const scope = { register: (modifiers: string[], key: string, func: Binding['func']) => bindings.push({ modifiers, key, func }) };
  registerScanKeys(scope as unknown as Scope, keys);
  return bindings;
}

/** The tab's keys with every step the book was asked to take. */
function bound(): { scope: Binding[]; steps: number[] } {
  const keys = new ScanKeys();
  const steps: number[] = [];
  keys.use((step) => steps.push(step));
  return { scope: scopeOf(keys), steps };
}

/** Space pressed on `target`, as Obsidian hands it to the scope: whether its default was let be. */
function space(scope: Binding[], target: Element, shift = false): unknown {
  const modifiers = shift ? 'Shift' : '';
  const binding = scope.find((candidate) => candidate.key === ' ' && candidate.modifiers.join() === modifiers);
  if (!binding) throw new Error('Space is not bound');
  let result: unknown;
  target.addEventListener('keydown', (event) => {
    if (event instanceof KeyboardEvent) result = binding.func(event);
  }, { once: true });
  target.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', shiftKey: shift, bubbles: true }));
  return result;
}

function element(html: string, select: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.append(host);
  const found = host.querySelector<HTMLElement>(select);
  if (!found) throw new Error(`no ${select}`);
  return found;
}

describe('the page keys in a book', () => {
  it('turn as the arrows do on PageUp and PageDown, and go to the first and last pages on Home and End', () => {
    const { scope, steps } = bound();
    for (const key of ['PageDown', 'PageUp', 'End', 'Home']) {
      const binding = scope.find((each) => each.key === key && each.modifiers.length === 0);
      expect(binding?.func(new KeyboardEvent('keydown', { key }))).toBe(false);
    }
    expect(steps).toEqual([1, -1, Infinity, -Infinity]);
  });

  it('are heard in Atlas\'s box too', () => {
    const keys = new ScanKeys();
    const steps: number[] = [];
    keys.use((step) => steps.push(step));
    const host = element('<div><div class="asi-book-spread" tabindex="-1"></div></div>', 'div');
    const stop = listenScanKeys(host, keys);
    for (const key of ['PageDown', 'End']) host.querySelector('.asi-book-spread')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    stop();
    expect(steps).toEqual([1, Infinity]);
  });
});

describe('Space in a book', () => {
  it('turns to the next spread, Shift+Space to the one before, and keeps the page from scrolling', () => {
    const { scope, steps } = bound();
    const page = element('<div class="asi-book-page"></div>', 'div');
    expect(space(scope, page)).toBe(false);
    expect(space(scope, page, true)).toBe(false);
    expect(steps).toEqual([1, -1]);
  });

  it('stays the field\'s while one is typed in, and the sheet\'s inside Atlas\'s sheet', () => {
    const { scope, steps } = bound();
    const fields = [
      element('<input type="text">', 'input'),
      element('<textarea></textarea>', 'textarea'),
      element('<select><option>a</option></select>', 'select'),
      element('<div contenteditable="true"></div>', 'div'),
      element('<div class="asi-book-sheet"><button type="button">Roll</button></div>', 'button'),
    ];
    for (const field of fields) {
      if (field instanceof HTMLElement && field.hasAttribute('contenteditable')) Object.defineProperty(field, 'isContentEditable', { value: true });
      expect(space(scope, field)).toBe(true);
      expect(space(scope, field, true)).toBe(true);
    }
    expect(steps).toEqual([]);
  });

  it('presses a focused button, a choice or a link, and turns no page: the key is the control\'s', () => {
    const { scope, steps } = bound();
    const controls = [
      element('<div class="asi-reader-bar"><button type="button">Zoom in</button></div>', 'button'),
      element('<div role="radiogroup"><span role="radio" tabindex="0">All</span></div>', '[role=radio]'),
      element('<a href="#page">Page 4</a>', 'a'),
    ];
    for (const control of controls) expect(space(scope, control)).toBe(true);
    expect(steps).toEqual([]);
  });

  it('presses a focused button in Atlas\'s box too, and turns the page from the book\'s pages', () => {
    const keys = new ScanKeys();
    const steps: number[] = [];
    keys.use((step) => steps.push(step));
    const host = element('<div><button type="button">Zoom in</button><div class="asi-book-spread" tabindex="-1"></div></div>', 'div');
    const stop = listenScanKeys(host, keys);
    const press = (target: Element | null): boolean => {
      const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
      target?.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect([press(host.querySelector('button')), press(host.querySelector('.asi-book-spread'))]).toEqual([false, true]);
    expect(steps).toEqual([1]);
    stop();
  });

  it('turns nothing while the book does not take its keys', () => {
    expect(space(scopeOf(new ScanKeys()), element('<div></div>', 'div'))).toBe(true);
  });
});

describe('Escape in a book', () => {
  const pressed = new KeyboardEvent('keydown', { key: 'Escape' });

  it('lets go of what is open inside a tool first, the latest first, and leaves the tool only then, whatever was set first', () => {
    const keys = new ScanKeys();
    const used: string[] = [];
    const wanted: boolean[] = [];
    keys.watchEscape((each) => wanted.push(each));
    keys.useEscape(() => used.push('tool') > 0, 'tool');
    const crop = keys.useEscape(() => used.push('crop') > 0);
    const card = keys.useEscape(() => used.push('card') > 0);
    expect([keys.escape(pressed), used]).toEqual([true, ['card']]);
    card();
    expect([keys.escape(pressed), used]).toEqual([true, ['card', 'crop']]);
    crop();
    expect([keys.escape(pressed), used]).toEqual([true, ['card', 'crop', 'tool']]);
    expect(wanted).toEqual([false, true, true, true]);
  });

  it('asks the next where one lets nothing go, and is not the book\'s once none is set', () => {
    const keys = new ScanKeys();
    const wanted: boolean[] = [];
    keys.watchEscape((each) => wanted.push(each));
    const leave = keys.useEscape(() => true, 'tool');
    const idle = keys.useEscape(() => false);
    expect(keys.escape(pressed)).toBe(true);
    leave();
    expect(keys.escape(pressed)).toBe(false);
    idle();
    expect([keys.escape(pressed), wanted.at(-1)]).toEqual([false, false]);
  });

  it('yields Escape to an open listbox or expanded combobox so dropdowns close without dropping the outer overlay', () => {
    const keys = new ScanKeys();
    const called: string[] = [];
    keys.useEscape(() => called.push('inside') > 0);
    const option = element('<div role="listbox"><button type="button" role="option">A</button></div>', '[role="option"]');
    const openCombo = element('<button type="button" role="combobox" aria-expanded="true">Pick</button>', '[role="combobox"]');
    const closedCombo = element('<button type="button" role="combobox" aria-expanded="false">Pick</button>', '[role="combobox"]');
    const dispatchEscape = (target: Element): boolean => {
      let used = false;
      target.addEventListener('keydown', (event) => {
        if (event instanceof KeyboardEvent) used = keys.escape(event);
      }, { once: true });
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return used;
    };
    expect([dispatchEscape(option), dispatchEscape(openCombo), dispatchEscape(closedCombo), called]).toEqual([false, false, true, ['inside']]);
  });
});
