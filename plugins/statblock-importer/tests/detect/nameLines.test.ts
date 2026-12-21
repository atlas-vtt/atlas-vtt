import { describe, expect, it } from 'vitest';
import { continuesParagraph, inFlow, nameLike } from '../../src/detect/nameLines';
import { FACES, LineBook } from '../support/bookLines';

describe('name-like lines', () => {
  it('takes a short own paragraph, not a sentence, a labelled line or a lede continuation', () => {
    const book = new LineBook()
      .line(['Moss Lurker', FACES.name])
      .gap(6)
      .line(['A lurker that waits in the reeds of the old fen for anyone who strays from the causeway', FACES.lede])
      .line(['and quiet arms', FACES.lede])
      .line(['It waits. It strikes.', FACES.body]);
    const [name, lede, rest, prose] = book.lines;
    expect(name && nameLike(book.lines, name, [])).toBe(true);
    expect(name && nameLike(book.lines, name, ['hp'])).toBe(false);
    expect(rest && continuesParagraph(book.lines, rest)).toBe(true);
    expect(rest && nameLike(book.lines, rest, [])).toBe(false);
    expect(lede && nameLike(book.lines, lede, [])).toBe(false);
    expect(prose && nameLike(book.lines, prose, [])).toBe(false);
  });

  it('reads a line reaching over another column in its flow', () => {
    const book = new LineBook().line(['Left', FACES.body]).column(1).line(['Right', FACES.body]);
    const [left, right] = book.lines;
    expect(left && right && inFlow(left, right)).toBe(false);
    expect(left && inFlow(left, { ...left, column: 1, bbox: [100, 0, 400, 10] })).toBe(true);
  });
});
