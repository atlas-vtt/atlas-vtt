// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { BookHeader } from '../../src/ui/panel/BookHeader';
import { bookPdf } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

let harness: BookHarness | null = null;
afterEach(() => harness?.unmount());

describe('the book\'s top row', () => {
  it('names the book and holds nothing that removes it: only Atlas\'s window buttons stand at the row\'s end', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [], { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
    harness = renderInBook(React.createElement(BookHeader), draft);
    const row = [...harness.host.querySelectorAll('.asi-book-header > :is(button, span[class], [role="radiogroup"])')].map((each) => each.getAttribute('aria-label') ?? each.className);
    expect(row).toEqual(['asi-scan__file', 'asi-header__spacer']);
  });
});
