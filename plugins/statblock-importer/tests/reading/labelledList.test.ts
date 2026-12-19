import { describe, expect, it } from 'vitest';
import { BX_CREATURE } from '../../src/atlasModel/statblocks/presets/bxCreature';
import { detectRecords } from '../../src/detect/detectRecords';
import { BookReader } from '../../src/textReader/bookReader';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import { FACES, LineBook } from '../support/bookLines';

/** An invented bestiary whose creatures end in a labelled ability, read into a template whose abilities are a list. */

const CREATURES = [
  { name: 'Mire Hound', hp: 6, morale: 7, special: 'Bites twice when it wins initiative.' },
  { name: 'Ash Crow', hp: 3, morale: 5, special: null },
  { name: 'Bog Hag', hp: 14, morale: 9, special: 'Curses anyone who meets her eyes.' },
  { name: 'Lamp Thief', hp: 5, morale: 6, special: 'Puts out every light nearby.' },
  { name: 'Grave Moth', hp: 2, morale: 4, special: null },
  { name: 'Iron Toad', hp: 20, morale: 8, special: 'Swallows a small foe whole.' },
];

function bestiary(label = 'Special'): LineBook {
  const book = new LineBook();
  CREATURES.forEach((creature, index) => {
    if (index % 3 === 0) book.page(index / 3);
    book.line([creature.name.toUpperCase(), FACES.name])
      .line(['HP:', FACES.label], [` ${creature.hp} `, FACES.body], ['Morale:', FACES.label], [` ${creature.morale}`, FACES.body]);
    if (creature.special) book.line([`${label}:`, FACES.label], [` ${creature.special}`, FACES.body]);
    book.gap(14);
  });
  return book;
}

function read(label?: string): RecordResult[] {
  const book = bestiary(label);
  const reader = new BookReader(book.lines, detectRecords(book.lines));
  reader.setTemplate(BX_CREATURE.template);
  return reader.apply(reader.derive(() => BX_CREATURE.template.id));
}

describe('a label that names an entry of a list field', () => {
  it('fills the list with one entry named by the label and leaves nothing of it unread', () => {
    const results = read();
    expect(results.map((result) => result.fields.traits?.value)).toEqual(CREATURES.map((creature) => (creature.special ? [{ name: 'Special', desc: creature.special }] : undefined)));
    expect(results.flatMap((result) => result.unmappedText)).toEqual([]);
    expect(results.map((result) => result.fields.hp?.value)).toEqual(CREATURES.map((creature) => creature.hp));
  });

  it('asks the user to check entries whose label is only a short form of the list\'s name', () => {
    expect(new Set(read().flatMap((result) => result.fields.traits?.status ?? []))).toEqual(new Set(['check']));
    expect(new Set(read('Traits').flatMap((result) => result.fields.traits?.status ?? []))).toEqual(new Set(['ok']));
  });
});
