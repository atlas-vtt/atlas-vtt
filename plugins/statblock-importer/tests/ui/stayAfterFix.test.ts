// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { TeachView } from '../../src/extract/extractionState';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import type { TeachState } from '../../src/teach/teachMachine';
import type { FieldFix } from '../../src/textReader/teach/fixes/fixTypes';
import { usePageCount } from '../../src/ui/panel/PanelContext';
import { shownPages } from '../../src/ui/read/pageView';
import { useBookView } from '../../src/ui/scan/book/BookContext';
import { Question } from '../../src/ui/scan/book/Question';
import { TeachOverlay } from '../../src/ui/scan/book/TeachOverlay';
import { useTeaching } from '../../src/ui/scan/book/useTeaching';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { unloadAfterTest } from '../support/unloadAfterTest';
import { renderInBook } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const SIZE = { width: 612, height: 792 };
const frame = (page: number): { parts: { page: number; rect: readonly [number, number, number, number] }[] } => ({ parts: [{ page, rect: [36, 72, 300, 400] }] });

/** Aboleth on page 1, Ogre on page 6, whose speed was not read. */
function book(): BookDraft {
  const { speed: _speed, ...ogre } = fiveE(6, 'Ogre').fields;
  return tickedDraftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {}, ['field-check:name']), { ...fiveE(6, 'Ogre'), fields: ogre }], CHOICE);
}

function asking(page: number, key: string): { teach: TeachView } {
  const state: TeachState = { phase: { kind: 'asking', question: { kind: 'value', statblock: frame(page), key, why: 'empty', certainty: 0 } }, step: 1, found: 2, toCheck: 2, fixes: [] };
  return { teach: { state, fixes: [], corrections: [], result: null } };
}

function Book(): React.JSX.Element {
  const { viewer } = useBookView();
  const pageCount = usePageCount();
  useTeaching();
  return React.createElement('div', { className: 'asi-book-spread' }, ...shownPages(viewer, pageCount).map((page) => React.createElement(TeachOverlay, { key: page, page, size: SIZE })), React.createElement(Question));
}

describe('a fix on the statblock the user is at', () => {
  it('leaves the view there when teaching then asks about a statblock elsewhere in the book', () => {
    const fix = vi.fn(async (_fix: FieldFix) => undefined);
    const teacher = { fix, fixAll: vi.fn(async () => undefined), unfix: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), seen: vi.fn() };
    const draft = book();
    const harness = renderInBook(React.createElement(Book), draft, null, { template: bookTemplate(draft), ...asking(6, 'speed') }, 6, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }, { teacher, teaches: true });
    unloadAfterTest(() => harness.unmount());
    harness.open(draft.statblocks.find(({ page }) => page === 6)?.id ?? '');
    harness.click([...harness.host.querySelectorAll('button')].find((each) => each.textContent === 'Type'));
    const input = harness.host.querySelector<HTMLInputElement>('.asi-value-card__input');
    React.act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '30 ft.');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    React.act(() => { input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(harness.edits.at(-1)).toMatchObject({ type: 'setField', key: 'speed', value: '30 ft.' });
    harness.set(asking(1, 'name'));
    expect(harness.viewer().page).toBe(6);
  });
});
