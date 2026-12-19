import { detectRecords } from '../../src/detect/detectRecords';
import type { Detection } from '../../src/detect/detectTypes';
import { BookReader } from '../../src/textReader/bookReader';
import { adversary, FACES, LineBook } from './bookLines';
import { ADVERSARIES, adversaryTemplate } from './templates';

/** The invented adversary book as lines, detected and read into the test template. */
export interface AdversaryBook {
  readonly book: LineBook;
  readonly detection: Detection;
  readonly reader: BookReader;
  readonly templateId: string;
}

export function adversaryBook(): AdversaryBook {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    adversary(book, entry.name, entry.tier, entry.kind, entry.stats, entry.features);
  });
  const detection = detectRecords(book.lines);
  const reader = new BookReader(book.lines, detection);
  const template = adversaryTemplate();
  reader.setTemplate(template);
  return { book, detection, reader, templateId: template.id };
}
