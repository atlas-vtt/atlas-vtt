// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookmarkRow } from '../../src/ui/read/BookmarkRow';
import '../support/panelDom';

/** A bookmark whose name the row cuts shows it whole in its tooltip; one shown whole has none. jsdom lays nothing out: the name's widths are given. */

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const NAME = 'Owlbear for the forest ambush';
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** The row with its name `wide` pixels wide in a place `room` wide; what a tooltip shows once the row has the focus. */
function tipOnFocus(wide: number, room: number): string | null {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(wide);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(room);
  const host = document.body.appendChild(document.createElement('ul'));
  root = createRoot(host);
  const none = (): void => undefined;
  act(() => root?.render(React.createElement(BookmarkRow, { entry: { page: 311, name: NAME, given: NAME }, naming: false, onGo: none, onName: none, onNamed: none, onRemove: none })));
  act(() => host.querySelector<HTMLButtonElement>('.asi-book-marks__go')?.focus());
  return document.querySelector('.tooltip-label')?.textContent ?? null;
}

describe('a bookmark\'s name in the list', () => {
  it('shows whole in the tooltip where the row cuts it', () => {
    expect(tipOnFocus(320, 120)).toBe(NAME);
  });

  it('has no tooltip where the row shows it whole', () => {
    expect(tipOnFocus(120, 120)).toBeNull();
  });
});
