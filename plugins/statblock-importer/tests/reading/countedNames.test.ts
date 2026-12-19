import { describe, expect, it } from 'vitest';
import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import { BookReader } from '../../src/textReader/bookReader';
import { adversary, FACES, LineBook } from '../support/bookLines';
import { ADVERSARIES, adversaryTemplate } from '../support/templates';

/** An invented bestiary of encounter groups: some names carry how many appear, as a number or a die. */

const COUNTED = ['3 Moss Lurkers', 'd4 Reed Witches'];

function read(template: StatblockTemplate): RecordResult[] {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    adversary(book, COUNTED[index] ?? entry.name, entry.tier, entry.kind, entry.stats, entry.features);
  });
  const reader = new BookReader(book.lines, detectRecords(book.lines));
  reader.setTemplate(template);
  return reader.apply(reader.derive(() => template.id));
}

const withCount = (template: StatblockTemplate): StatblockTemplate => ({ ...template, fields: [...template.fields, { key: 'number_appearing', label: 'Number Appearing', type: 'text' }] });

describe('reading names a count stands before', () => {
  it('reads the count into the number appearing field and the rest as the name', () => {
    const results = read(withCount(adversaryTemplate()));
    expect(results.map((result) => [result.name, result.fields.number_appearing?.value])).toEqual([
      ['Moss Lurkers', '3'],
      ['Reed Witches', 'd4'],
      ...ADVERSARIES.slice(2).map((entry) => [entry.name, undefined]),
    ]);
  });

  it('leaves the count for the GM where the template has no field for it', () => {
    const [first] = read(adversaryTemplate());
    expect([first?.name, first?.unmappedText]).toEqual(['Moss Lurkers', ['3']]);
  });
});
