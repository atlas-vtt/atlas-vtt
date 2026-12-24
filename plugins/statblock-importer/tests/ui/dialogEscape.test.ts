// @vitest-environment jsdom
import { X } from 'lucide-react';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MotionGlobalConfig } from 'framer-motion';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Dialog } from '../../src/ui/common/Dialog';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
beforeAll(() => { MotionGlobalConfig.skipAnimations = true; });
afterAll(() => { MotionGlobalConfig.skipAnimations = false; });

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

/** A dialog open in a book's panel, with a field that uses Escape itself, and a note beside the panel. */
function mounted(onClose: () => void): { readonly panel: HTMLElement; readonly note: HTMLElement; readonly page: HTMLElement; readonly field: HTMLElement } {
  const panel = document.createElement('div');
  panel.className = 'asi-panel';
  const note = document.createElement('textarea');
  document.body.append(panel, note);
  root = createRoot(panel);
  const field = React.createElement('input', { key: 'field', className: 'own' });
  const page = React.createElement('button', { key: 'page', className: 'page' });
  act(() => root?.render([page, React.createElement(Dialog, { key: 'dialog', open: true, title: 'Import options', icon: X, onClose, children: field })]));
  const own = panel.querySelector<HTMLElement>('.own')!;
  // The field uses Escape itself, as an open list of options does.
  own.addEventListener('keydown', (event) => event.key === 'Escape' && event.preventDefault());
  return { panel, note, page: panel.querySelector<HTMLElement>('.page')!, field: own };
}

function escape(target: EventTarget): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(event));
  return event;
}

describe('a dialog over a book', () => {
  it('closes on an Escape pressed on the page or in its panel before the focus is in it, and lets none of it through to what closes the book', () => {
    const onClose = vi.fn();
    const { page } = mounted(onClose);
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    const onBody = escape(document.body);
    const inPanel = escape(page);
    document.removeEventListener('keydown', behind);
    expect([onClose.mock.calls.length, onBody.defaultPrevented, inPanel.defaultPrevented, behind.mock.calls.length]).toEqual([2, true, true, 0]);
  });

  it('leaves an Escape to a control inside that uses it, and to a note beside the panel', () => {
    const onClose = vi.fn();
    const { field, note } = mounted(onClose);
    escape(field);
    escape(note);
    expect(onClose).not.toHaveBeenCalled();
    escape(field.closest('[role="dialog"]')!);
    expect(onClose).toHaveBeenCalledOnce();
  });
});
