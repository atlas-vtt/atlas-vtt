// @vitest-environment jsdom
import React, { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { useBookView, useDraft } from '../../src/ui/scan/book/BookContext';
import { dropUnderStatus } from '../../src/ui/scan/book/clearOfStatus';
import { StatblockBox } from '../../src/ui/scan/book/PageOverlays';
import { StatusLine } from '../../src/ui/scan/book/StatusLine';
import { declarations } from '../support/stylesheet';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const PAGE = { width: 612, height: 792 };
const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;
const UNDONE = { removed: ['a'], restored: [], kept: [], tokens: 0 };

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) };
}

/** Where the spread lays its parts on the screen: the line over it near its top, the box's top edge just under that. */
const LAID: Record<string, DOMRect> = {
  'asi-book-status': rect(300, 12, 400, 36),
  'asi-book-box': rect(350, 30, 300, 400),
  'asi-book-box__actions': rect(0, 0, 80, 28),
};

/** The spread: a statblock's box on a page, and the line over the spread. */
function Spread(): React.JSX.Element {
  const statblock = useDraft().statblocks[0];
  const { viewer } = useBookView();
  return React.createElement('div', { className: 'asi-book__spread' },
    statblock && React.createElement(StatblockBox, { statblock, rect: statblock.rect, page: PAGE, main: true }),
    React.createElement(StatusLine, { viewer }));
}

let view: BookHarness | null = null;
afterEach(() => {
  view?.unmount();
  view = null;
  vi.restoreAllMocks();
});

function hover(): void {
  act(() => view?.host.querySelector('.asi-book-box')?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
}

function drop(): string {
  return (view?.host.querySelector('.asi-book-box__actions') as HTMLElement).style.getPropertyValue('--asi-actions-drop');
}

describe('the actions on a statblock\'s box and the line over the spread', () => {
  it('moves the actions of a box whose top edge lies under the line just below it, and back once the line is gone', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function laid(this: HTMLElement) {
      return LAID[[...this.classList].find((name) => name in LAID) ?? ''] ?? rect(0, 0, 0, 0);
    });
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth', {})], CHOICE);
    view = renderInBook(React.createElement(Spread), draft, null, { template: bookTemplate(draft), undone: UNDONE });
    hover();
    // The actions' top edge, centred on the box's top at 30, lies at 16: 36 pixels lower it clears the line's bottom, at 48, by 4.
    expect(drop()).toBe('36px');
    view.set({ undone: null });
    // The spread is watched for the line coming and going, which it hears after the change.
    await act(() => Promise.resolve());
    expect(view.host.querySelector('.asi-book-status')).toBeNull();
    expect(drop()).toBe('');
  });

  it('leaves the actions on the box\'s top edge where the line lies elsewhere', () => {
    expect(dropUnderStatus(rect(350, 300, 300, 400), rect(0, 0, 80, 28), LAID['asi-book-status']!)).toBe(0);
    expect(dropUnderStatus(rect(0, 30, 200, 400), rect(0, 0, 80, 28), LAID['asi-book-status']!)).toBe(0);
  });

  it('draws the actions moved down by the drop the box gives them', () => {
    expect(declarations('.asi-importer .asi-book-box__actions')).toContain('transform: translate(-50%, calc(-50% + var(--asi-actions-drop, 0px)))');
  });
});
