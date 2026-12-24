import { describe, expect, it } from 'vitest';
import type { StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import type { BookLine } from '../../src/detect/detectTypes';
import { recordStatblock } from '../../src/textReader/teach/boxes/recordParts';
import { draggedOver, lineLetters } from '../support/lineLetters';
import type { FieldFix, FixValue } from '../../src/textReader/teach/fixes/fixTypes';
import { teachBook, type TextTeaching } from '../../src/textReader/teach/teachBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { adversary, FACES, LineBook } from '../support/bookLines';
import { inventedGlyphs } from '../support/inventedGlyphs';
import { ADVERSARIES, adversaryTemplate } from '../support/templates';

/**
 * What fixes teach a whole book: the invented adversaries, read into the test template, the first
 * boxed, fixed value by value as a user would, and what each step shows.
 */

interface Taught {
  readonly lines: readonly BookLine[];
  /** A fix of the statblock named so. */
  readonly fix: (name: string, key: string, value: FixValue) => FieldFix;
  /** The words of a value printed after `before` in the statblock named so. */
  readonly over: (name: string, before: string, value: string) => FixValue;
  readonly teach: (fixes: readonly FieldFix[]) => TextTeaching;
}

/** `template`: the one template offered; `null` offers none, so no template reads the book. */
function taught(book: LineBook, template: StatblockTemplate | null = adversaryTemplate()): Taught {
  const { lines } = book;
  const detection = detectRecords(lines);
  const teaching = new TeachingBook({ lines, detection, skipped: [], glyphs: inventedGlyphs(lines) });
  const recordOf = (name: string): NonNullable<(typeof detection.records)[number]> => {
    const found = detection.records.find((record) => record.nameLines.some((at) => lines[at]?.text.toLowerCase() === name.toLowerCase()));
    if (!found) throw new Error(`no record named ${name}`);
    return found;
  };
  const boxes = detection.records.slice(0, 1).map((record) => recordStatblock(lines, record));
  return {
    lines,
    fix: (name, key, value) => ({ statblock: recordStatblock(lines, recordOf(name)), key, value }),
    over: (name, before, value) => {
      const record = recordOf(name);
      const line = record.lines.map((at) => lines[at]).find((each) => each?.text.includes(`${before}${value}`));
      if (!line) throw new Error(`no line of ${name} prints ${before}${value}`);
      const chars = lineLetters(line);
      const from = chars.map((char) => char.text).join('').indexOf(`${before}${value}`) + before.length;
      const first = chars[from]?.box;
      const last = chars[from + value.length - 1]?.box;
      if (!first || !last) throw new Error('no boxes');
      return { kind: 'region', words: draggedOver(lines, line.page, [[first[0] + 0.5, line.bbox[1], last[2] - 0.5, line.bbox[3]]]) };
    },
    teach: (fixes) => teachBook(teaching, { boxes, answers: [], fixes }, [], template ? [{ json: template }] : []),
  };
}

function adversaries(): LineBook {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    adversary(book, entry.name, entry.tier, entry.kind, entry.stats, entry.features);
  });
  return book;
}

const value = (step: TextTeaching, name: string, key: string): unknown => step.read.statblocks.find((statblock) => String(statblock.fields.name).toLowerCase() === name.toLowerCase())?.fields[key];

describe('fixes taught to a whole book', () => {
  it('reads the book as printed before any fix', () => {
    const { teach } = taught(adversaries());
    expect(ADVERSARIES.map((entry) => [value(teach([]), entry.name, 'hp'), value(teach([]), entry.name, 'stress')])).toEqual(ADVERSARIES.map((entry) => [entry.stats.hp, entry.stats.stress]));
  });

  it('sets a value shown under a label that names another field on its own statblock alone, and carries it to none', () => {
    const { fix, over, teach } = taught(adversaries());
    const step = teach([fix('Reed Witch', 'hp', over('Reed Witch', 'Stress: ', '4'))]);
    expect(ADVERSARIES.map((entry) => value(step, entry.name, 'hp'))).toEqual(ADVERSARIES.map((entry) => (entry.name === 'Reed Witch' ? 4 : entry.stats.hp)));
    expect(step.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
  });

  it('carries a value shown under a label the template knows nothing of to the whole kind, and lets a later fix of the field under another such label beat it', () => {
    const { fix, over, teach } = taught(unknownLabels(ADVERSARIES.length));
    expect(ADVERSARIES.map((entry) => value(teach([]), entry.name, 'hp'))).toEqual(ADVERSARIES.map(() => undefined));
    const vigor = fix('Reed Witch', 'hp', over('Reed Witch', 'Vigor: ', '5'));
    expect(ADVERSARIES.map((entry) => value(teach([vigor]), entry.name, 'hp'))).toEqual(ADVERSARIES.map((entry) => entry.stats.hp));
    const grit = fix('Glass Moth', 'hp', over('Glass Moth', 'Grit: ', String(gritOf(ADVERSARIES[4].stats))));
    expect(ADVERSARIES.map((entry) => value(teach([vigor, grit]), entry.name, 'hp'))).toEqual(ADVERSARIES.map((entry) => (entry.name === 'Reed Witch' ? 5 : gritOf(entry.stats))));
  });

  it('keeps a value the user confirmed as it showed when a later fix rebinds its field, and says the later fix contradicts it', () => {
    const { fix, over, teach } = taught(unknownLabels(ADVERSARIES.length));
    const vigor = fix('Reed Witch', 'hp', over('Reed Witch', 'Vigor: ', '5'));
    const confirmed = fix('Moss Lurker', 'hp', { kind: 'right' });
    const grit = fix('Glass Moth', 'hp', over('Glass Moth', 'Grit: ', String(gritOf(ADVERSARIES[4].stats))));
    const step = teach([vigor, confirmed, grit]);
    expect(value(step, 'Moss Lurker', 'hp')).toBe(4);
    expect(value(step, 'Salt Giant', 'hp')).toBe(gritOf(ADVERSARIES[3].stats));
    expect(step.fixes).toEqual([{ fix: 0, reach: 'kind', contradicts: [] }, { fix: 1, reach: 'statblock', contradicts: [] }, { fix: 2, reach: 'kind', contradicts: [0, 1] }]);
  });

  it('shows the name of a statblock no template reads, and sets a value shown there on that statblock alone', () => {
    const { fix, over, teach } = taught(adversaries(), null);
    expect(ADVERSARIES.map((entry) => value(teach([]), entry.name, 'name'))).toEqual(ADVERSARIES.map((entry) => entry.name));
    const step = teach([fix('Moss Lurker', 'hp', over('Moss Lurker', 'HP: ', '4'))]);
    expect(ADVERSARIES.map((entry) => value(step, entry.name, 'hp'))).toEqual(ADVERSARIES.map((entry) => (entry.name === 'Moss Lurker' ? '4' : undefined)));
  });

  it('sets a value shown in words that do not fit the field on its own statblock alone', () => {
    const { fix, over, teach } = taught(adversaries());
    const step = teach([fix('Moss Lurker', 'hp', over('Moss Lurker', 'Motives & Tactics: ', 'Lurk, pounce, vanish'))]);
    expect(ADVERSARIES.slice(1).map((entry) => value(step, entry.name, 'hp'))).toEqual(ADVERSARIES.slice(1).map((entry) => entry.stats.hp));
    expect(step.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
  });

  it('empties a field on its own statblock alone where the kind\'s other statblocks read it as the field wants', () => {
    const { fix, teach } = taught(adversaries());
    const step = teach([fix('Moss Lurker', 'stress', { kind: 'none' })]);
    expect(ADVERSARIES.map((entry) => value(step, entry.name, 'stress'))).toEqual([undefined, ...ADVERSARIES.slice(1).map((entry) => entry.stats.stress)]);
    expect(step.fixes).toEqual([{ fix: 0, reach: 'statblock', contradicts: [] }]);
  });

  it('stops reading a field for the whole kind where most of its other statblocks read a value that does not fit it', () => {
    const template = adversaryTemplate();
    const numbered: StatblockTemplate = { ...template, fields: template.fields.map((field) => (field.key === 'motives_and_tactics' ? { ...field, type: 'number' } : field)) };
    const { fix, teach } = taught(adversaries(), numbered);
    expect(value(teach([]), 'Reed Witch', 'motives_and_tactics')).toBeDefined();
    const step = teach([fix('Moss Lurker', 'motives_and_tactics', { kind: 'none' })]);
    expect(ADVERSARIES.map((entry) => value(step, entry.name, 'motives_and_tactics'))).toEqual(ADVERSARIES.map(() => undefined));
    expect(step.fixes).toEqual([{ fix: 0, reach: 'kind', contradicts: [] }]);
  });

  it('carries a rule a fix made on one kind to the other kinds read into the same template', () => {
    const { fix, over, teach } = taught(unknownLabels(3));
    const vigor = teach([fix('Reed Witch', 'hp', over('Reed Witch', 'Vigor: ', '5'))]);
    expect(['Ash Hound', 'Salt Giant', 'Bog Warden'].map((name) => value(vigor, name, 'hp'))).toEqual([1, 9, 7]);
  });

  it('reads a drag over the whole line a value is read from as that value, and carries nothing', () => {
    const { fix, over, teach } = taught(twoKinds());
    const tier = teach([fix('Moss Lurker', 'type', over('Moss Lurker', '', 'Tier 1 Skulk'))]);
    expect(['Moss Lurker', 'Reed Witch', 'Salt Giant'].map((name) => value(tier, name, 'type'))).toEqual(['Skulk', 'Support', 'Bruiser']);
  });
});

/** A number every adversary prints under Grit, a label no template knows. */
const gritOf = (stats: { readonly hp: number; readonly stress: number }): number => stats.hp + stats.stress + 10;

/**
 * The invented adversaries with their hit points printed under Vigor and a second number under Grit, labels the
 * template knows nothing of; those from `second` on in a second kind, their names set smaller.
 */
function unknownLabels(second: number): LineBook {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    const name = index < second ? FACES.name : { ...FACES.name, name: 'Serif-Bold', size: 12, color: 0x203060 };
    book.line([entry.name.toUpperCase(), name])
      .line([`Tier ${entry.tier} ${entry.kind}`, FACES.tier])
      .line([`A ${entry.kind.toLowerCase()} made up for this test.`, FACES.lede])
      .line(['Motives & Tactics:', FACES.label], [' Lurk, pounce, vanish', FACES.body])
      .line(['Difficulty:', FACES.label], [` ${entry.stats.difficulty} | `, FACES.body], ['Thresholds:', FACES.label], [' 5/9 | ', FACES.body], ['Vigor:', FACES.label], [` ${entry.stats.hp} | `, FACES.body], ['Stress:', FACES.label], [` ${entry.stats.stress}`, FACES.body])
      .line(['Grit:', FACES.label], [` ${gritOf(entry.stats)} | `, FACES.body], ['ATK:', FACES.label], [' +1 | ', FACES.body], [`${entry.stats.weapon}:`, FACES.label], [' Melee | 1d8+1 phy', FACES.body])
      .line(['FEATURES', FACES.head]);
    for (const [feature, text] of entry.features) book.line([`${feature}:`, FACES.entry], [` ${text}`, FACES.body]);
    book.gap(14);
  });
  return book;
}

/** The invented adversaries, the last three in a second kind: their names set smaller, a line on where they are found above the lede. */
function twoKinds(): LineBook {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    if (index < 3) {
      adversary(book, entry.name, entry.tier, entry.kind, entry.stats, entry.features);
      return;
    }
    book.line([entry.name.toUpperCase(), { ...FACES.name, name: 'Serif-Bold', size: 12, color: 0x203060 }])
      .line([`Tier ${entry.tier} ${entry.kind}`, FACES.tier])
      .line(['Found where the reeds grow thick.', FACES.lede])
      .line([`A ${entry.kind.toLowerCase()} made up for this test.`, FACES.lede])
      .line(['Motives & Tactics:', FACES.label], [' Lurk, pounce, vanish', FACES.body])
      .line(['Difficulty:', FACES.label], [` ${entry.stats.difficulty} | `, FACES.body], ['Thresholds:', FACES.label], [' 5/9 | ', FACES.body], ['HP:', FACES.label], [` ${entry.stats.hp} | `, FACES.body], ['Stress:', FACES.label], [` ${entry.stats.stress}`, FACES.body])
      .line(['FEATURES', FACES.head]);
    for (const [feature, text] of entry.features) book.line([`${feature}:`, FACES.entry], [` ${text}`, FACES.body]);
    book.gap(14);
  });
  return book;
}
