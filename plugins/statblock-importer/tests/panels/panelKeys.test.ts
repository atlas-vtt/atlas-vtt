// @vitest-environment jsdom
import { X } from 'lucide-react';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Scope } from 'obsidian';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { PanelMode } from '../../src/panels/panelPlace';
import { Dialog } from '../../src/ui/common/Dialog';
import { registerScanKeys, ScanKeys } from '../../src/ui/read/scanKeys';
import { useHoldKeys } from '../../src/ui/read/useHoldKeys';
import { atlasView, layersOver, page, workspaceOf } from './panelHarness';

beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });
afterEach(() => document.body.replaceChildren());

type Bound = (event: KeyboardEvent) => unknown;

/**
 * A book's page in a real panel left `mode`, its keys bound as the overlay binds them, with a dialog over the book that
 * the test opens and closes, holding the keys as the book's own dialogs do. What each key pressed on `target` did: whether a page was turned.
 */
async function bookIn(mode: PanelMode): Promise<{ readonly press: (target: Element, key: string) => boolean; readonly frame: () => HTMLElement; readonly page: () => HTMLElement; readonly asking: (open: boolean) => void }> {
  const { app } = workspaceOf(mode);
  const { stand } = await atlasView();
  const layers = layersOver(app, stand);
  const keys = new ScanKeys();
  let steps = 0;
  keys.use(() => steps++);
  const bindings = new Map<string, Bound>();
  const scope = {
    register: (modifiers: string[], key: string, func: Bound) => {
      bindings.set(`${modifiers.join('+')}|${key}`, func);
      return key;
    },
    unregister: (key: string) => bindings.delete(`|${key}`),
  };
  registerScanKeys(scope as unknown as Scope, keys);
  let ask: (open: boolean) => void = () => undefined;
  function Book(): React.JSX.Element {
    const [open, setOpen] = React.useState(false);
    ask = setOpen;
    useHoldKeys(keys, open);
    const answer = React.createElement('button', { type: 'button', className: 'answer' }, 'Cancel');
    return React.createElement('div', { className: 'book-page', tabIndex: 0 }, React.createElement(Dialog, { open, title: 'Deep Dwellers', icon: X, onClose: () => setOpen(false), footer: answer, children: 'Sure?' }));
  }
  const shown = page({ mount: (into) => {
    const root = createRoot(into);
    act(() => root.render(React.createElement(Book)));
    return () => root.unmount();
  } });
  await act(() => layers.open(shown.panel));
  const press = (target: Element, key: string): boolean => {
    const before = steps;
    target.addEventListener('keydown', (event) => {
      if (event instanceof KeyboardEvent) bindings.get(`|${key}`)?.(event);
    }, { once: true });
    act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
    return steps > before;
  };
  return {
    press,
    frame: () => shown.host()!.closest<HTMLElement>('.asi-panel')!,
    page: () => shown.host()!.querySelector<HTMLElement>('.book-page')!,
    asking: (open) => act(() => ask(open)),
  };
}

describe.each(['floating', 'full'] as const)('a book in a %s panel', (mode) => {
  it('turns its pages with the arrow keys and Space wherever the focus is in it, and not while a dialog over it asks', async () => {
    const book = await bookIn(mode);
    expect([book.frame().getAttribute('role'), book.press(book.page(), 'ArrowRight'), book.press(book.page(), ' '), book.press(book.frame(), 'ArrowLeft')]).toEqual(['dialog', true, true, true]);
    book.asking(true);
    const button = document.body.querySelector('button.answer');
    if (!button) throw new Error('The dialog did not open.');
    expect([book.press(book.page(), 'ArrowRight'), book.press(button, ' '), book.press(book.frame(), 'ArrowLeft')]).toEqual([false, false, false]);
    book.asking(false);
    expect(book.press(book.page(), 'ArrowRight')).toBe(true);
  });
});
