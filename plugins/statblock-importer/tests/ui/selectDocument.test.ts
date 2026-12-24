// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { Select } from '../../src/ui/kit/Select';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const OPTIONS = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }, { value: 'c', label: 'C' }];

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

/** A select mounted in a document of its own, as a popout window's panel is. */
function mountedInOwnDocument(): Document {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const doc = frame.contentDocument as Document;
  const host = doc.createElement('div');
  doc.body.append(host);
  root = createRoot(host);
  act(() => root?.render(React.createElement(Select<string>, { value: 'a', options: OPTIONS, onChange: () => undefined, labelledBy: 'label' })));
  act(() => host.querySelector<HTMLButtonElement>('[role="combobox"]')?.click());
  return doc;
}

describe('Select in its own document', () => {
  it('closes on a press outside it in the document it is in', () => {
    const doc = mountedInOwnDocument();
    expect(doc.querySelector('[role="listbox"]')).not.toBeNull();
    act(() => { doc.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    expect(doc.querySelector('[role="listbox"]')).toBeNull();
  });

  it('moves from the focused option of that document with the arrow keys', () => {
    const doc = mountedInOwnDocument();
    const list = doc.querySelector<HTMLElement>('[role="listbox"]');
    act(() => { list?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(doc.activeElement?.textContent).toBe('B');
  });
});
