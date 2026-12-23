import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import type { RecordResult } from '../../src/textReader/fill/fillTypes';
import { BookReader } from '../../src/textReader/bookReader';
import { adversary, FACES, LineBook } from '../support/bookLines';
import { ADVERSARIES, adversaryTemplate } from '../support/templates';

/** An invented bestiary whose statblocks are named as `nameOf` names them. */
function read(nameOf: (name: string) => string): RecordResult[] {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    adversary(book, nameOf(entry.name), entry.tier, entry.kind, entry.stats, entry.features);
  });
  const template = adversaryTemplate();
  const reader = new BookReader(book.lines, detectRecords(book.lines));
  reader.setTemplate(template);
  return reader.apply(reader.derive(() => template.id));
}

describe('names several statblocks of a kind share', () => {
  it('doubts a name nearly all statblocks of the kind are read with', () => {
    const results = read(() => 'Combat');
    expect(results.length).toBe(ADVERSARIES.length);
    expect(results.map((result) => result.fields.name?.status)).toEqual(ADVERSARIES.map(() => 'check'));
  });

  it('doubts a name two statblocks of the kind share where the rest are named apart', () => {
    const shared = new Set<string>(ADVERSARIES.slice(0, 2).map((entry) => entry.name));
    const results = read((name) => (shared.has(name) ? 'Combat' : name));
    expect(results.map((result) => result.fields.name?.status)).toEqual(ADVERSARIES.map((entry) => (shared.has(entry.name) ? 'check' : 'ok')));
  });

  it('leaves names that differ undoubted', () => {
    const results = read((name) => name);
    expect(results.map((result) => result.fields.name?.status)).toEqual(ADVERSARIES.map(() => 'ok'));
  });
});
