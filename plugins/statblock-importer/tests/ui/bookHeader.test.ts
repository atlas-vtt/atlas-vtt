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
  it('holds the tools at its start and the book\'s name after them, and nothing that removes it: Atlas\'s window buttons alone stand at the row\'s end', () => {
    const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [], { templateId: null, createMode: 'new', folder: 'Deep Dwellers' });
    harness = renderInBook(React.createElement(BookHeader), draft);
    const row = [...harness.host.querySelectorAll('.asi-book-header > :not([hidden])')].map((each) => each.className);
    expect([row, harness.host.querySelector('.asi-book-header button:not(.asi-book-header__start button)')]).toEqual([['asi-book-header__start', 'asi-scan__file'], null]);
  });
});
