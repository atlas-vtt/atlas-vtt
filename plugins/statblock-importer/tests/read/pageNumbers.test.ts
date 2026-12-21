import { describe, expect, it } from 'vitest';
import { fileNumbers, labelNumbers, offsetNumbers } from '../../src/read/pageNumbers';
import { printedOffset, type NumberedLine, type NumberedPage } from '../../src/read/printedOffset';

/** A book's pages by the numbers printed on them, from its labels, its pages' print, or the file's count. */

describe('a book\'s page numbers', () => {
  it('by an offset: the printed number shown, a typed number read as printed, "#" for the file\'s count, none below one', () => {
    const numbers = offsetNumbers(300, -2);
    expect([numbers.label(113), numbers.printed(1), numbers.pageOf('112'), numbers.pageOf('p. 112'), numbers.pageOf('#112'), numbers.pageOf('299'), numbers.printedPage(1)]).toEqual(['112', false, 113, 113, 111, null, 2]);
  });

  it('by the PDF\'s labels: roman numerals and prefixes, typed in any case, and the file\'s count by "#"', () => {
    const numbers = labelNumbers(['Cover', 'i', 'ii', '1', '2', 'A-1']);
    expect([numbers?.source, numbers?.label(1), numbers?.pageOf('II'), numbers?.pageOf('a-1'), numbers?.pageOf('2'), numbers?.pageOf('#2'), numbers?.printedPage(1)]).toEqual(['labels', 'i', 2, 5, 4, 1, 3]);
  });

  it('takes labels that only count the pages as the file\'s count, known, and none as none', () => {
    expect([labelNumbers(['1', '2', '3'])?.source, labelNumbers(['1', '2', '3'])?.printedPage(2), labelNumbers(['', ''])]).toEqual(['printed', 1, null]);
  });

  it('by the file\'s count where the numbering is not known', () => {
    const numbers = fileNumbers(10);
    expect([numbers.label(0), numbers.pageOf('page 4'), numbers.pageOf('#4'), numbers.pageOf('11'), numbers.printedPage(4)]).toEqual(['1', 3, 3, null, null]);
  });
});

/** A page of 800 points whose foot prints `foot` and whose body holds `body`. */
const BODY: NumberedLine['rect'] = [50, 400, 300, 412];
const FOOT: NumberedLine['rect'] = [280, 770, 320, 782];
const page = (index: number, foot: string | null, body = 'The goblins wait 30 feet away'): NumberedPage => ({
  page: index,
  height: 800,
  lines: [{ text: body, rect: BODY }, ...(foot === null ? [] : [{ text: foot, rect: FOOT }])],
});

describe('the offset read off the pages', () => {
  it('is the one the pages\' head or foot numbers agree on, alone, leading or trailing a running foot', () => {
    const pages = Array.from({ length: 12 }, (_, at) => page(at + 4, [String(at + 3), `${at + 3} Chapter One`, `Page ${at + 3}`][at % 3] ?? null));
    expect(printedOffset(pages)?.offset).toBe(-2);
  });

  it('is none where too few pages agree, where the numbers disagree, or where the only numbers stand in the body', () => {
    const few = Array.from({ length: 6 }, (_, at) => page(at, String(at + 1)));
    const mixed = Array.from({ length: 16 }, (_, at) => page(at, String(at % 2 ? at + 1 : at + 9)));
    const body = Array.from({ length: 16 }, (_, at) => page(at, null, String(at + 1)));
    // Ten pages agree, three each print another: under four in five of the pages that print one agree.
    const unsteady = [...Array.from({ length: 10 }, (_, at) => page(at, String(at + 1))), ...[20, 30, 40].map((at, n) => page(at, String(at + 5 + n)))];
    expect([printedOffset(few), printedOffset(mixed), printedOffset(body), printedOffset(unsteady)]).toEqual([null, null, null, null]);
  });
});
