// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TeachView } from '../../src/extract/extractionState';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { draftOf, type BookDraft } from '../../src/scanJob/book/bookDraft';
import type { TeachState } from '../../src/teach/teachMachine';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { usePageCount } from '../../src/ui/panel/PanelContext';
import { shownPages } from '../../src/ui/read/pageView';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { useBookView } from '../../src/ui/scan/book/BookContext';
import { useTurnDrawn } from '../../src/ui/scan/book/cardInView';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SIZE = { width: 612, height: 792 };
const frame = (page: number): { parts: { page: number; rect: readonly [number, number, number, number] }[] } => ({ parts: [{ page, rect: [36, 72, 300, 400] }] });

/** Aboleth on page 1, Ogre on page 6, whose speed was not read. */
function book(): BookDraft {
  const { speed: _speed, ...ogre } = fiveE(6, 'Ogre').fields;
  return draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['field-check:name']), { ...fiveE(6, 'Ogre'), fields: ogre }], CHOICE);
}

function asking(page: number, key: string): { teach: TeachView } {
  const state: TeachState = { phase: { kind: 'asking', question: { kind: 'value', statblock: frame(page), key, why: 'empty', certainty: 0 } }, step: 1, found: 2, toCheck: 2, fixes: [] };
  return { teach: { state, drawing: null, fixes: [], result: null } };
}

function Book(): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  useTeaching(viewer, dispatch);
  useTurnDrawn(viewer.turn, dispatch);
  return React.createElement('div', { className: 'asi-book-spread' }, ...shownPages(viewer, pageCount).map((page) => React.createElement(TeachOverlay, { key: page, page, size: SIZE })));
}

type Edges = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/**
 * The spread's view laid out 600 by 800 and every question's card where `card` places it in the spread; how far the
 * view was scrolled since.
 */
function laidOut(host: HTMLElement, card: (element: HTMLElement) => Edges): () => { x: number; y: number } {
  const view = host.querySelector<HTMLElement>('.asi-book-spread');
  if (!view) throw new Error('no view');
  const scrolled = { x: 0, y: 0 };
  // A card is drawn at its place, moved by its own shift and against the view's scroll.
  const drawn = (element: HTMLElement): Edges => {
    const shift = (property: string): number => Number.parseFloat(element.style.getPropertyValue(property)) || 0;
    const [x, y] = [shift('--asi-card-x'), shift('--asi-card-y')];
    const at = card(element);
    return { left: at.left + x - scrolled.x, right: at.right + x - scrolled.x, top: at.top + y - scrolled.y, bottom: at.bottom + y - scrolled.y };
  };
  Object.defineProperty(view, 'scrollLeft', { get: () => scrolled.x, set: (x: number) => { scrolled.x = x; } });
  Object.defineProperty(view, 'scrollTop', { get: () => scrolled.y, set: (y: number) => { scrolled.y = y; } });
  const edges = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { left, right, top, bottom } = this === view ? { left: 0, right: 600, top: 0, bottom: 800 } : this.classList.contains('asi-teach-card') ? drawn(this as HTMLElement) : { left: 0, right: 0, top: 0, bottom: 0 };
    return { left, right, top, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) };
  });
  unloadAfterTest(() => edges.mockRestore());
  return () => ({ ...scrolled });
}

const OTHER_PAGE: Edges = { left: 700, right: 900, top: 100, bottom: 200 };
const boxCardOffView = (element: HTMLElement): Edges => (element.classList.contains('asi-value-card') ? { left: 100, right: 300, top: 100, bottom: 200 } : OTHER_PAGE);

function askingBox(step: number, certainty: number, fixes: readonly FieldFix[]): { teach: TeachView } {
  const phase = step === 0 ? { kind: 'idle' as const } : { kind: 'asking' as const, question: { kind: 'statblock' as const, candidate: { ...frame(2), certainty } } };
  return { teach: { state: { phase, step, found: 2, toCheck: 1, fixes: [] }, drawing: null, fixes, result: null } };
}

function reading(step: number, fixes: readonly FieldFix[]): { teach: TeachView } {
  return { teach: { state: { phase: { kind: 'reading' }, step, found: 2, toCheck: 1, fixes: [] }, drawing: null, fixes, result: null } };
}

describe('a fix on the statblock the user is at', () => {
  it('leaves the view there when teaching then asks about a statblock elsewhere in the book', () => {
    const fix = vi.fn(async (_fix: FieldFix) => undefined);
    const teacher = { fix, fixAll: vi.fn(async () => undefined), unfix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), seen: vi.fn() };
    const draft = book();
    const harness = renderInBook(React.createElement(Book), draft, null, { template: bookTemplate(draft), ...asking(6, 'speed') }, 6, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }, { teacher, teaches: true });
    unloadAfterTest(() => harness.unmount());
    harness.click([...harness.host.querySelectorAll('button')].find((each) => each.textContent === 'Type'));
    const input = harness.host.querySelector<HTMLInputElement>('.asi-value-card__input');
    React.act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '30 ft.');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    React.act(() => { input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect((fix.mock.calls[0]?.[0] as FieldFix | undefined)?.value).toEqual({ kind: 'typed', text: '30 ft.' });
    harness.set(asking(1, 'name'));
    expect([harness.viewer().page, harness.viewer().shown]).toEqual([6, 'statblock-6']);
  });

  it('leaves the view, the sheet and the spread\'s scroll where they are when the step a fix starts asks, and asks again, whether a box on the spread\'s other page is a statblock', () => {
    const teacher = { fix: vi.fn(async () => undefined), fixAll: vi.fn(async () => undefined), unfix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), seen: vi.fn(), answer: vi.fn(async () => undefined) };
    const draft = book();
    const harness = renderInBook(React.createElement(Book), draft, null, { template: bookTemplate(draft), ...askingBox(0, 0, []) }, 1, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }, { teacher, teaches: true });
    unloadAfterTest(() => harness.unmount());
    const scrolled = laidOut(harness.host, boxCardOffView);
    const first: FieldFix = { statblock: frame(1), key: 'name', value: { kind: 'typed', text: 'Aboleth' } };
    const second: FieldFix = { statblock: frame(1), key: 'hp', value: { kind: 'typed', text: '150' } };
    // A book never read: its first fix starts the first step, which asks about the box; each fix after it asks again.
    harness.set(reading(1, [first]));
    harness.set(askingBox(1, 0.4, [first]));
    expect(harness.host.querySelector('.asi-teach-card:not(.asi-value-card) .asi-teach-card__question')?.textContent).toBe('Is this a statblock?');
    harness.set(reading(2, [first, second]));
    harness.set(askingBox(2, 0.5, [first, second]));
    expect({ page: harness.viewer().page, shown: harness.viewer().shown, scrolled: scrolled() }).toEqual({ page: 1, shown: null, scrolled: { x: 0, y: 0 } });
  });

  it('scrolls the spread to the question whether a box is a statblock where the view turns to it, a box drawn and no fix asking it', () => {
    const teacher = { fix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), answer: vi.fn(async () => undefined) };
    const draft = book();
    const harness = renderInBook(React.createElement(Book), draft, null, { template: bookTemplate(draft), ...askingBox(0, 0, []) }, 1, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }, { teacher, teaches: true });
    unloadAfterTest(() => harness.unmount());
    const scrolled = laidOut(harness.host, boxCardOffView);
    harness.set(reading(1, []));
    harness.set(askingBox(1, 0.4, []));
    expect({ page: harness.viewer().page, scrolled: scrolled().x }).toEqual({ page: 2, scrolled: OTHER_PAGE.right - 596 });
  });

  it('scrolls the spread to the value Next to check asks about where its card already stood away from it', () => {
    const draft = book();
    const bar = React.createElement(BookBar, { onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined });
    const harness = renderInBook(React.createElement(React.Fragment, null, bar, React.createElement(Book)), draft, null, { template: bookTemplate(draft) }, 1, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings });
    unloadAfterTest(() => harness.unmount());
    // Aboleth's name, in doubt, stands on the spread's other side, out of the view the user panned to.
    const scrolled = laidOut(harness.host, () => OTHER_PAGE);
    expect(scrolled().x).toBe(0);
    harness.click([...harness.host.querySelectorAll('button')].find((each) => each.textContent === 'Next to check'));
    expect({ shown: harness.viewer().shown, scrolled: scrolled().x }).toEqual({ shown: 'statblock-1', scrolled: OTHER_PAGE.right - 596 });
  });
});
