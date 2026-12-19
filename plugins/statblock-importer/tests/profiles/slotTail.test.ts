import { describe, expect, it } from 'vitest';
import type { FieldValue, StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { detectRecords } from '../../src/detect/detectRecords';
import { parseProfile } from '../../src/profiles/profileValidation';
import { BookReader } from '../../src/textReader/bookReader';
import { applyProfile } from '../../src/textReader/profile/applyProfile';
import { factsFromDetection } from '../../src/textReader/profile/bookFacts';
import { matchProfiles } from '../../src/textReader/profile/profileMatch';
import { adversary, FACES, LineBook } from '../support/bookLines';
import { TAIL_PROFILE as PROFILE, tailTemplate as template } from '../support/tailProfile';
import { ADVERSARIES } from '../support/templates';

/**
 * A layout whose line under the name ends in one more value after a separator (`TAIL_PROFILE`): the reading puts that
 * end in its own field and the rest in the slot's field, in any template that has the end's field. Every text is invented.
 */

const KINDS = ['Skulk—Cunning—Fickle', 'Support', 'Minion—Witless—Placid', 'Bruiser—Dim—Fickle', 'Ranged—Keen—Placid', 'Leader—Wise—Stern'];

interface Read {
  readonly type: FieldValue | undefined;
  readonly alignment: FieldValue | undefined;
  /** The fields read with a doubt. */
  readonly doubted: readonly string[];
}

/** Each statblock's type and alignment, read through the profile into `chosen`; `bare`: the first one's kind line prints its kind alone, without its tier. */
function read(chosen: StatblockTemplate, kinds: readonly string[] = KINDS, bare = false): Read[] {
  const book = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) book.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    const kind = kinds[index] ?? KINDS[index] ?? '';
    const at = book.lines.length;
    adversary(book, entry.name, entry.tier, kind, entry.stats, entry.features);
    const line = bare && index === 0 ? book.lines[at + 1] : undefined;
    const [span] = line?.spans ?? [];
    if (line && span) book.lines[at + 1] = { ...line, text: kind, spans: [{ ...span, text: kind }] };
  });
  const detection = detectRecords(book.lines);
  const reader = new BookReader(book.lines, detection);
  reader.setTemplate(chosen);
  const best = matchProfiles([PROFILE], factsFromDetection(book.lines, detection)).best;
  if (!best) throw new Error('The profile does not know the book.');
  const { mapping } = applyProfile(reader.derive(() => chosen.id), PROFILE, best, (id) => reader.templatePartsOf(id));
  return reader.apply(mapping).map((result) => ({
    type: result.fields.type?.value,
    alignment: result.fields.alignment?.value,
    doubted: ['type', 'alignment'].filter((key) => result.fields[key]?.status === 'check'),
  }));
}

describe('a slot whose line ends in another field', () => {
  it('validates', () => {
    expect(parseProfile(JSON.parse(JSON.stringify(PROFILE))).problems).toEqual([]);
  });

  it('reads the end after the last separator into its field and the rest into the slot’s', () => {
    expect(read(template({ alignment: true, type: true }))).toEqual([
      { type: 'Tier 1 Skulk—Cunning', alignment: 'Fickle', doubted: [] },
      { type: 'Tier 2 Support', alignment: undefined, doubted: ['type'] },
      { type: 'Tier 1 Minion—Witless', alignment: 'Placid', doubted: [] },
      { type: 'Tier 3 Bruiser—Dim', alignment: 'Fickle', doubted: [] },
      { type: 'Tier 2 Ranged—Keen', alignment: 'Placid', doubted: [] },
      { type: 'Tier 2 Leader—Wise', alignment: 'Stern', doubted: [] },
    ]);
  });

  it('doubts the slot’s own field of a line set unlike the layout’s, and not the end read after its separator', () => {
    const KIND = 'Skulk—Odd–Shape—Fickle';
    const [first] = read(template({ alignment: true, type: true }), [KIND]);
    expect(first).toEqual({ type: 'Tier 1 Skulk—Odd–Shape', alignment: 'Fickle', doubted: ['type'] });
  });

  it('puts no value in the slot’s own field where the line starts with the separator', () => {
    const [first] = read(template({ alignment: true, type: true }), ['—Fickle'], true);
    expect(first).toEqual({ type: undefined, alignment: 'Fickle', doubted: [] });
  });

  it('reads the end in a template without the slot’s field, and the whole line in one without the end’s', () => {
    expect(read(template({ alignment: true, type: false })).map((each) => each.alignment)).toEqual(['Fickle', undefined, 'Placid', 'Fickle', 'Placid', 'Stern']);
    expect(read(template({ alignment: false, type: true })).map((each) => each.type)).toEqual(KINDS.map((kind, at) => `Tier ${ADVERSARIES[at]?.tier ?? ''} ${kind}`));
  });

  it('is refused with a separator that holds letters', () => {
    const [variant] = PROFILE.variants;
    if (!variant) throw new Error('No variant.');
    const slot = { ...variant.slots[0], tail: { after: 'or', target: { label: 'alignment', type: 'text' } } };
    expect(parseProfile({ ...PROFILE, variants: [{ ...variant, slots: [slot] }] }).problems[0]).toMatch(/tail\.after/);
  });
});
