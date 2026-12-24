import { describe, expect, it } from 'vitest';
import { recurringLabels, statClusters } from '../../src/detect/statLines';
import { FACES, LineBook } from '../support/bookLines';

function statPage(book: LineBook, page: number): void {
  book.page(page)
    .line(['Name', FACES.name])
    .line(['AC', FACES.label], [' 13 ', FACES.body], ['HP', FACES.label], [' 9', FACES.body])
    .line(['Speed', FACES.label], [' 30', FACES.body])
    .line(['Some prose that names no label at all.', FACES.body])
    .line(['More prose, still without a label.', FACES.body])
    .line(['And a third line of prose.', FACES.body]);
}

describe('recurring labels and stat clusters', () => {
  it('keeps styled labels that recur on two pages, and clusters their lines', () => {
    const book = new LineBook();
    for (let page = 0; page < 3; page++) statPage(book, page);
    const labels = recurringLabels(book.lines);
    expect([...labels.lead].sort()).toEqual(['ac', 'hp', 'speed']);
    const clusters = statClusters(book.lines, labels.labels, new Set());
    expect(clusters).toHaveLength(3);
    expect([...(clusters[0]?.labels ?? [])].sort()).toEqual(['ac', 'hp', 'speed']);
  });

  it('needs more than a label seen on a single page of a book of two', () => {
    const book = new LineBook();
    statPage(book, 0);
    statPage(book, 0);
    statPage(book, 0);
    book.page(1).line(['A page of prose that names no label at all.', FACES.body]);
    expect(recurringLabels(book.lines).lead.size).toBe(0);
  });

  it('learns the labels of a book of one page on that page', () => {
    const book = new LineBook();
    statPage(book, 0);
    statPage(book, 0);
    statPage(book, 0);
    expect([...recurringLabels(book.lines).lead].sort()).toEqual(['ac', 'hp', 'speed']);
  });
});
