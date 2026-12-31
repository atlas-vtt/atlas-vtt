import React, { act } from 'react';
import { Dices } from 'lucide-react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import '../../styles/importer.scss';
import { Dialog } from '../../src/ui/common/Dialog';
import { Button, Select } from '../../src/ui/common/primitives';
import { OBSIDIAN } from '../support/kitStage';

/** A select in a dialog, with more options than the dialog has room for: its list is whole, over the dialog's own buttons. */

const OPTIONS = [
  ...['Gloom & Grot', 'Lanterns', 'Mire', 'Old Roads', 'Salt', 'Thorn'].map((label) => ({ value: label, label, group: 'Game systems' })),
  ...['Beasts', 'Creature'].map((label) => ({ value: label, label, group: 'Your templates' })),
  { value: 'another', label: 'Another system' },
];

let root: Root | null = null;

beforeAll(async () => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  await page.viewport(900, 700);
  document.head.append(Object.assign(document.createElement('style'), { textContent: `body { ${OBSIDIAN.dark} margin: 0; font: 13px sans-serif; } button { height: 22px; }` }));
  document.body.className = 'theme-dark';
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

function opened(): { readonly list: () => HTMLElement | null; readonly onClose: ReturnType<typeof vi.fn>; readonly change: () => HTMLElement } {
  const host = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'asi-importer asi-view' }));
  host.style.cssText = 'position: relative; width: 900px; height: 700px;';
  const onClose = vi.fn();
  root = createRoot(host);
  act(() => root?.render(React.createElement(Dialog, {
    open: true, title: 'Game system', icon: Dices, onClose, footer: React.createElement(Button, { type: 'button', className: 'change' }, 'Change'),
    children: React.createElement(React.Fragment, null, React.createElement('span', { id: 'system' }, 'Game system'), React.createElement(Select<string>, { value: '', placeholder: 'Choose', options: OPTIONS, labelledBy: 'system', onChange: () => undefined })),
  })));
  act(() => host.querySelector<HTMLElement>('[role="combobox"]')?.click());
  return { list: () => host.querySelector('[role="listbox"]'), onClose, change: () => host.querySelector<HTMLElement>('.change')! };
}

describe('a select in a dialog', () => {
  it('opens its list whole over the dialog\'s buttons, each option as tall as a control', async () => {
    const { list, change } = opened();
    await new Promise((done) => setTimeout(done, 250));
    const options = [...list()!.querySelectorAll('[role="option"]')];
    const height = document.querySelector('[role="combobox"]')!.getBoundingClientRect().height;
    expect(options.map((option) => option.getBoundingClientRect().height)).toEqual(options.map(() => height));
    expect([...list()!.querySelectorAll('.asi-select-group-label')].map((label) => label.textContent)).toEqual(['Game systems', 'Your templates']);
    const [box, button] = [list()!.getBoundingClientRect(), change().getBoundingClientRect()];
    // The list reaches past the button: where both are, the list is what is seen and pressed.
    expect(box.top < button.top && box.bottom > button.bottom).toBe(true);
    const hit = document.elementFromPoint(Math.min(box.right, button.right) - 6, (button.top + button.bottom) / 2);
    expect(list()!.contains(hit)).toBe(true);
    expect(box.bottom).toBeLessThanOrEqual(700);
  });

  it('closes with Escape, and leaves the dialog open', () => {
    const { list, onClose } = opened();
    // Nothing is chosen yet: the keys are the list's all the same.
    const option = document.activeElement!;
    expect(option.textContent).toBe('Gloom & Grot');
    act(() => { option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
    expect([list(), onClose.mock.calls.length]).toEqual([null, 0]);
  });
});
