// @vitest-environment jsdom
import React, { act } from 'react';
import type { App } from 'obsidian';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { usePanel } from '../../src/ui/panel/PanelContext';
import { fiveE } from '../scanJob/scanFixtures';
import { makeJob } from '../scanJob/scanJobFixtures';
import '../support/panelDom';
import { button, overlayFor, panels, settle } from './overlaySupport';

/** Every page turned, by the book's PDF hash and step. */
const turns: string[] = [];

// A book's page as the keys see it: a page that keeps a press from moving the focus (as one does that draws a square),
// a button that opens a menu, and a select that steps through its options with the arrow keys.
vi.mock('../../src/ui/panel/BookShell', () => ({
  BookShell: (): React.JSX.Element => {
    const { keys, session } = usePanel();
    React.useEffect(() => keys.use((step) => turns.push(`${session.sha256.slice(0, 1)}${step}`)), [keys, session]);
    return React.createElement('div', null,
      React.createElement('div', { className: 'page', onPointerDown: (event: React.PointerEvent) => event.preventDefault() }),
      React.createElement('button', { className: 'menu', 'aria-haspopup': 'menu' }, 'Import choices'),
      React.createElement('button', { className: 'select', role: 'combobox' }, 'Collection'));
  },
}));

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => {
  document.body.replaceChildren();
  turns.length = 0;
});

interface KeptScope {
  readonly parent?: KeptScope;
  readonly keys: readonly { readonly modifiers: readonly string[]; readonly key: string; readonly func: (event: KeyboardEvent) => unknown }[];
}

/**
 * A key pressed where the focus is, as Obsidian's keymap takes it on its way there: the scope pushed last, else the
 * app's, then their parents; a handler's `false` stops it. What it turned, and whether its default was prevented.
 */
function key(app: App, name: string, shift = false): { readonly turned: string[]; readonly prevented: boolean } {
  const before = turns.length;
  const event = new KeyboardEvent('keydown', { key: name, shiftKey: shift, bubbles: true, cancelable: true });
  const keymap = (pressed: Event): void => {
    const modifiers = shift ? ['Shift'] : [];
    const pushed = (app.keymap as unknown as { scopes: KeptScope[] }).scopes;
    for (let scope: KeptScope | undefined = pushed.at(-1) ?? (app.scope as unknown as KeptScope); scope; scope = scope.parent) {
      const binding = scope.keys.find((candidate) => candidate.key === name && candidate.modifiers.join() === modifiers.join());
      if (!binding) continue;
      if (binding.func(event) === false) pressed.preventDefault();
      return;
    }
  };
  window.addEventListener('keydown', keymap, { capture: true, once: true });
  act(() => { (document.activeElement ?? document.body).dispatchEvent(event); });
  return { turned: turns.slice(before), prevented: event.defaultPrevented };
}

/** A note's text field outside every panel, the focus in it. */
function typingInNote(): HTMLInputElement {
  const field = document.body.appendChild(document.createElement('input'));
  field.focus();
  return field;
}

function press(target: Element): void {
  act(() => { target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 })); });
}

/** Two books over Atlas's view: `a`, whose PDF's hash starts with b, and `c`, whose starts with c. */
async function twoBooks() {
  const a = makeJob([fiveE(1, 'Aboleth')], 8).job;
  const c = makeJob([fiveE(2, 'Basilisk')], 8, { sha256: 'c'.repeat(64) }).job;
  const { overlay, app } = overlayFor([a, c]);
  const show = async (job: typeof a): Promise<void> => { await overlay.show(job.sha256); await settle(); };
  return { a, c, app, overlay, show, dispose: (): void => { a.dispose(); c.dispose(); } };
}

describe('a book\'s keys', () => {
  it('come with a press on its page, though the page keeps the press from moving the focus', async () => {
    const { a, app, show, dispose } = await twoBooks();
    await show(a);
    typingInNote();
    expect(key(app, 'ArrowRight').turned).toEqual([]);
    press(panels()[0]!.host.querySelector('.page')!);
    expect([panels()[0]!.host.contains(document.activeElement), key(app, 'ArrowRight').turned]).toEqual([true, ['b1']]);
    dispose();
  });

  it('turn its pages from its panel\'s own buttons, where Space presses the button', async () => {
    const { a, app, show, dispose } = await twoBooks();
    await show(a);
    button(panels()[0]!.frame, 'Full screen').focus();
    expect(key(app, 'ArrowRight').turned).toEqual(['b1']);
    expect(key(app, 'ArrowLeft').turned).toEqual(['b-1']);
    expect(key(app, ' ')).toEqual({ turned: [], prevented: false });
    dispose();
  });

  it('pass a closed menu\'s button by, and stay with a select that steps through its options', async () => {
    const { a, app, show, dispose } = await twoBooks();
    await show(a);
    panels()[0]!.host.querySelector<HTMLElement>('.menu')!.focus();
    expect(key(app, 'ArrowRight').turned).toEqual(['b1']);
    panels()[0]!.host.querySelector<HTMLElement>('.select')!.focus();
    expect(key(app, 'ArrowRight').turned).toEqual([]);
    dispose();
  });

  it('are the book\'s once it is back from the stash, without a click; stashed, it takes no focus', async () => {
    const { a, app, show, dispose } = await twoBooks();
    await show(a);
    const [shown] = panels();
    act(() => button(shown!.frame, 'Stash (M)').click());
    expect([shown!.frame.hasAttribute('inert'), document.activeElement, key(app, 'ArrowRight').turned]).toEqual([true, document.body, []]);
    const stash = document.querySelector<HTMLElement>('.asi-stash')!;
    // One stashed book: a press on the heap brings it back.
    act(() => button(stash, 'Deep Dwellers').click());
    expect([shown!.frame.hasAttribute('inert'), shown!.host.contains(document.activeElement), key(app, 'ArrowRight').turned]).toEqual([false, true, ['b1']]);
    dispose();
  });

  it('go to the book the user opened or showed last, and stay in a field the user types in', async () => {
    const { a, c, app, show, dispose } = await twoBooks();
    await show(a);
    await show(c);
    expect(key(app, 'ArrowRight').turned).toEqual(['c1']);
    await show(a);
    expect(key(app, 'ArrowRight').turned).toEqual(['b1']);
    const field = typingInNote();
    await show(c);
    expect([document.activeElement, key(app, 'ArrowRight').turned]).toEqual([field, []]);
    dispose();
  });

  it('turn only the book last pressed, and none while a note has the focus', async () => {
    const { a, c, app, show, dispose } = await twoBooks();
    await show(a);
    await show(c);
    const [first, second] = panels();
    press(first!.host.querySelector('.page')!);
    expect(key(app, 'ArrowRight').turned).toEqual(['b1']);
    press(second!.host.querySelector('.page')!);
    expect(key(app, 'ArrowRight').turned).toEqual(['c1']);
    typingInNote();
    expect(key(app, 'ArrowRight').turned).toEqual([]);
    dispose();
  });
});
