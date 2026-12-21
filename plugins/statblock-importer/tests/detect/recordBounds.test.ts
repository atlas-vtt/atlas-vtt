import { describe, expect, it } from 'vitest';
import type { BookLine } from '../../src/detect/detectTypes';
import { nameLike } from '../../src/detect/nameLines';
import { recordBody } from '../../src/detect/recordBounds';
import { FACES, LineBook } from '../support/bookLines';

describe('where a record ends', () => {
  it('leaves the caption and the heading over the next record to what follows', () => {
    const book = new LineBook()
      .line(['Moss Lurker', FACES.name])
      .line(['Hit Points 14', FACES.label])
      .line(['Armor 12', FACES.label])
      .page(1)
      .line(['A lurker waiting in the reeds', FACES.lede])
      .gap(6)
      .line(['Fen Things', FACES.name])
      .gap(6)
      .line(['Reed Hag', FACES.name]);
    const isName = (line: BookLine): boolean => nameLike(book.lines, line, []);
    expect(recordBody(book.lines, [0], 5, isName).lines).toEqual([1, 2]);
  });

  it('keeps the short last line of a body that does not break, in whatever look', () => {
    const book = new LineBook()
      .line(['Moss Lurker', FACES.name])
      .line(['Hit Points 14', FACES.label])
      .gap(6)
      .line(['Claws d4', FACES.entry])
      .gap(6)
      .line(['Reed Hag', FACES.name]);
    const isName = (line: BookLine): boolean => nameLike(book.lines, line, []);
    expect(recordBody(book.lines, [0], 3, isName).lines).toEqual([1, 2]);
  });

  it('keeps what a body takes in past a break when it goes on there in its own look', () => {
    const book = new LineBook()
      .line(['Moss Lurker', FACES.name])
      .line(['Hit Points 14', FACES.label])
      .column(1)
      .line(['Armor 12', FACES.label])
      .gap(6)
      .line(['Reed Hag', FACES.name]);
    const isName = (line: BookLine): boolean => nameLike(book.lines, line, []);
    expect(recordBody(book.lines, [0], 3, isName).lines).toEqual([1, 2]);
  });
});
