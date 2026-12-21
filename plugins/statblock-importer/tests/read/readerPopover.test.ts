// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Highlight } from '../../src/read/readerTypes';
import { ReaderProvider, type Reader } from '../../src/ui/read/ReaderContext';
import { HighlightPopover, SelectionPopover } from '../../src/ui/read/ReaderPopover';
import {
  initialPopoverState,
  popoverEnterFrames,
  popoverExitFrames,
  removeExitingPopover,
  transitionPopoverState,
} from '../../src/ui/read/popoverMotion';
import { IDLE } from '../../src/ui/read/readerFocus';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { bookPdf } from '../scanJob/scanFixtures';
import { memoryReader } from './readerFixtures';
import { sessionStandIn } from '../support/sessionStandIn';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

const PAGE = { width: 600, height: 800 };
const DATA = { lines: [], links: [], toPage: null };
const RECTS = [[100, 100, 200, 120]] as const;
const HIGHLIGHT: Highlight = { id: 'h1', page: 2, rects: [[100, 100, 200, 120]], text: 'old gate', color: 'green', createdAt: 1 };

let root: Root | null = null;
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => root?.unmount());
  root = null;
  document.body.replaceChildren();
});

function rendered(popover: React.ReactElement): HTMLElement {
  const job = sessionStandIn({ reader: memoryReader(bookPdf('f00d', 'Book.pdf', 9)) }, { extracted: false }).session;
  const reader: Reader = { focus: IDLE, dispatchFocus: () => undefined, mark: null, go: () => undefined, link: () => null };
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job), children: React.createElement(ReaderProvider, { value: reader, children: popover }) })));
  return host;
}

/** The popover's controls in the order they stand. */
function controls(host: HTMLElement): string[] {
  return [...host.querySelectorAll('.asi-reader-popover :is(.asi-reader-popover__colors, .asi-reader-popover__actions button)')].map((each) => each.getAttribute('aria-label') ?? each.textContent ?? '');
}

describe('the Read tab\'s popovers', () => {
  it('stand in one order: the colours, Copy link, then a highlight\'s note and its way to remove it', () => {
    expect(controls(rendered(React.createElement(SelectionPopover, { selection: { page: 2, rects: RECTS, text: 'old gate' }, data: DATA, page: PAGE })))).toEqual(['Highlight colour', 'Copy link']);
    act(() => root?.unmount());
    expect(controls(rendered(React.createElement(HighlightPopover, { highlight: HIGHLIGHT, data: DATA, page: PAGE })))).toEqual(['Highlight colour', 'Copy link', 'Add a note', 'Remove highlight']);
  });

  it('have actions that are icons alone, each named for assistive technology, in either popover alike', () => {
    const actions = (host: HTMLElement): (string | null)[][] => [...host.querySelectorAll('.asi-reader-popover__actions button')].map((each) => [each.getAttribute('aria-label'), each.textContent, each.querySelector('svg') ? 'icon' : null]);
    const selection = actions(rendered(React.createElement(SelectionPopover, { selection: { page: 2, rects: RECTS, text: 'old gate' }, data: DATA, page: PAGE })));
    act(() => root?.unmount());
    const highlight = actions(rendered(React.createElement(HighlightPopover, { highlight: HIGHLIGHT, data: DATA, page: PAGE })));
    expect([selection, highlight]).toEqual([[['Copy link', '', 'icon']], [['Copy link', '', 'icon'], ['Add a note', '', 'icon'], ['Remove highlight', '', 'icon']]]);
  });

  it('shows the live note editor immediately for a noted highlight without reading-mode toggle, unfocused until clicked', () => {
    const host = rendered(React.createElement(HighlightPopover, { highlight: { ...HIGHLIGHT, note: 'Watch the threshold' }, data: DATA, page: PAGE }));
    const field = host.querySelector<HTMLTextAreaElement>('.asi-reader-note__field');
    expect([
      host.querySelector('.asi-reader-note__text'),
      field?.value,
      document.activeElement === field,
      controls(host),
    ]).toEqual([null, 'Watch the threshold', false, ['Highlight colour', 'Copy link', 'Edit note', 'Remove highlight']]);
  });
});
describe('highlighting text that is highlighted already', () => {
  /** A line set in a font whose every character is 6 points wide and 10 high. */
  const text = 'Open the gate';
  const boxes = Array.from(text).flatMap((_, index) => [72 + index * 6, 100, 72 + (index + 1) * 6, 110]);
  const lines = [{ text, first: 0, boxes, box: [72, 100, 150, 110] as const, dir: [1, 0] as const }];

  it('leaves one highlight on a text: the new one takes the word highlighted before', () => {
    vi.stubGlobal('activeDocument', document);
    const reader = memoryReader(bookPdf('f00d', 'Book.pdf', 9));
    reader.edit({ type: 'highlight', highlight: { id: 'word', page: 2, rects: [[102, 100, 120, 110]], text: 'the', color: 'yellow', createdAt: 1 } });
    const job = sessionStandIn({ reader }, { extracted: false }).session;
    const host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    const popover = React.createElement(SelectionPopover, { selection: { page: 2, rects: [[72, 100, 150, 110]], text }, data: { lines, links: [], toPage: null }, page: PAGE });
    const dispatched: unknown[] = [];
    const context: Reader = { focus: IDLE, dispatchFocus: (action) => void dispatched.push(action), mark: null, go: () => undefined, link: () => null };
    act(() => root?.render(React.createElement(PanelProvider, { value: panelOf(job), children: React.createElement(ReaderProvider, { value: context, children: popover }) })));
    act(() => host.querySelector<HTMLElement>('.asi-reader-popover [role="group"] button')?.click());
    const saved = reader.store.getState().highlights;
    expect(saved.map((each) => [each.text, each.rects])).toEqual([[text, [[72, 100, 150, 110]]]]);
    expect(dispatched).toEqual([{ type: 'open', id: saved[0]?.id, page: 2 }]);
  });
});

describe('reader popover motion keyframes and presence state', () => {
  it('mirrors vertical enter/exit keyframes between below and above and omits transforms under reduced motion', () => {
    const belowIn = popoverEnterFrames('below', false);
    const aboveIn = popoverEnterFrames('above', false);
    const belowOut = popoverExitFrames('below', false);
    const aboveOut = popoverExitFrames('above', false);
    expect([belowIn[0]?.transform, aboveIn[0]?.transform]).toEqual(['translateY(-5px) scale(0.96)', 'translateY(5px) scale(0.96)']);
    expect([belowOut[1]?.transform, aboveOut[1]?.transform]).toEqual(['translateY(-3px) scale(0.97)', 'translateY(3px) scale(0.97)']);
    expect(popoverEnterFrames('below', true)).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(popoverExitFrames('above', true, { opacity: 0.7, transform: 'none' })).toEqual([{ opacity: 0.7 }, { opacity: 0 }]);
  });

  it('keeps one shell key for Selection -> Highlight on the same rects, cross-transitions distinct highlights, and clears exiting entries on page turn', () => {
    const selection = { kind: 'selection', selection: { page: 2, rects: RECTS, text: 'old gate' } } as const;
    const sameSpot = { kind: 'highlight', highlight: HIGHLIGHT } as const;
    const other = { kind: 'highlight', highlight: { ...HIGHLIGHT, id: 'h2', rects: [[100, 400, 200, 420]] as const } } as const;

    let state = initialPopoverState(2, null, DATA);
    state = transitionPopoverState(state, 2, selection, DATA);
    const selKey = state.active?.key;
    expect([selKey, state.exiting.length]).toEqual([1, 0]);

    // Promoting selection to a highlight on the same rects keeps the same shell key with no exiting ghost.
    state = transitionPopoverState(state, 2, sameSpot, DATA);
    expect([state.active?.key, state.active?.target.kind, state.exiting.length]).toEqual([selKey, 'highlight', 0]);

    // Switching to another highlight moves the first to exiting and opens a new shell key.
    state = transitionPopoverState(state, 2, other, DATA);
    expect([state.active?.key, state.exiting.map((entry) => entry.key)]).toEqual([2, [1]]);

    // Re-opening h1 while h1 is exiting drops its duplicate exiting ghost and moves h2 to exiting.
    state = transitionPopoverState(state, 2, sameSpot, DATA);
    expect([state.active?.key, state.exiting.map((entry) => entry.key)]).toEqual([3, [2]]);

    state = removeExitingPopover(state, 2);
    expect(state.exiting).toEqual([]);

    // Closing moves active to exiting; turning the page drops any exiting popovers from the previous page.
    state = transitionPopoverState(state, 2, null, DATA);
    expect([state.active, state.exiting.map((entry) => entry.key)]).toEqual([null, [3]]);
    state = transitionPopoverState(state, 3, null, DATA);
    expect([state.page, state.active, state.exiting]).toEqual([3, null, []]);
  });
});
