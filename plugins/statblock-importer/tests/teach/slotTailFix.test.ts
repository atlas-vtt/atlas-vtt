import { describe, expect, it } from 'vitest';
import { detectRecords } from '../../src/detect/detectRecords';
import { BookReader } from '../../src/textReader/bookReader';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';
import { filledBy } from '../../src/textReader/model/ruleFields';
import { applyProfile } from '../../src/textReader/profile/applyProfile';
import { factsFromDetection } from '../../src/textReader/profile/bookFacts';
import { matchProfiles } from '../../src/textReader/profile/profileMatch';
import { recordStatblock } from '../../src/textReader/teach/boxes/recordParts';
import { boundTo, unbound } from '../../src/textReader/teach/fixes/fixRules';
import { teachBook } from '../../src/textReader/teach/teachBook';
import { TeachingBook } from '../../src/textReader/teach/teachingBook';
import { templateFit } from '../../src/textReader/template/templateFit';
import { adversary, FACES, LineBook } from '../support/bookLines';
import { inventedGlyphs } from '../support/inventedGlyphs';
import { draggedOver, lineLetters } from '../support/lineLetters';
import { TAIL_PROFILE, tailTemplate } from '../support/tailProfile';
import { ADVERSARIES } from '../support/templates';

/**
 * A slot whose line ends in another field (`TAIL_PROFILE`: a temper after the kind line's last dash) fills two fields,
 * and every rule that asks what a slot fills, or takes a field from it, knows both. Each statblock also prints its
 * temper under a label of its own ("Ethos: Lawful"), which the template knows nothing of. Every text is invented.
 */

const KINDS = ['Skulk—Cunning—Fickle', 'Support—Meek—Stern', 'Minion—Witless—Placid', 'Bruiser—Dim—Fickle', 'Ranged—Keen—Placid', 'Leader—Wise—Stern'];
const ETHOS = ['Lawful', 'Neutral', 'Good', 'Evil', 'Unaligned', 'Varies'];
const TEMPLATE = tailTemplate({ alignment: true, type: true });

function book(): LineBook {
  const lines = new LineBook();
  ADVERSARIES.forEach((entry, index) => {
    if (index % 2 === 0) lines.page(index / 2).line(['Chapter of invented foes', FACES.heading]).gap(10);
    adversary(lines, entry.name, entry.tier, KINDS[index] ?? '', entry.stats, entry.features, [[['Ethos:', FACES.label], [` ${ETHOS[index] ?? ''}`, FACES.body]]]);
  });
  return lines;
}

function profiled(): { readonly reader: BookReader; readonly variant: VariantMapping } {
  const { lines } = book();
  const detection = detectRecords(lines);
  const reader = new BookReader(lines, detection);
  reader.setTemplate(TEMPLATE);
  const best = matchProfiles([TAIL_PROFILE], factsFromDetection(lines, detection)).best;
  if (!best) throw new Error('The profile does not know the book.');
  const [variant] = applyProfile(reader.derive(() => TEMPLATE.id), TAIL_PROFILE, best, (id) => reader.templatePartsOf(id)).mapping.variants;
  if (!variant) throw new Error('The profile read no kind.');
  return { reader, variant };
}

/** The words of "Ethos: <its ethos>"'s value in the first statblock, as a drag over them takes them. */
function overEthos(lines: LineBook['lines']): ReturnType<typeof draggedOver> {
  const line = lines.find((each) => each.text.startsWith('Ethos: '));
  const letters = line ? lineLetters(line) : [];
  const [first, last] = [letters['Ethos: '.length]?.box, letters.at(-1)?.box];
  if (!line || !first || !last) throw new Error('No statblock prints an ethos.');
  return draggedOver(lines, line.page, [[first[0] + 0.5, line.bbox[1], last[2] - 0.5, line.bbox[3]]]);
}

const kindLine = (variant: VariantMapping): NonNullable<VariantMapping['slots'][number]> => {
  const rule = variant.slots.find((slot) => slot.tail);
  if (!rule) throw new Error('No slot of the kind has a tail.');
  return rule;
};

describe('a slot whose line ends in another field', () => {
  it('fills that field as well as its own, and a template with that field leaves it used', () => {
    const { reader, variant } = profiled();
    expect([...filledBy(kindLine(variant))].sort()).toEqual(['alignment', 'type']);
    const parts = reader.templatePartsOf(TEMPLATE.id);
    const readings = reader.readingsOf(variant);
    if (!parts || !readings) throw new Error('The kind was not read.');
    expect(templateFit(readings.readings, readings.vocabulary, variant, parts).unused).not.toContain('alignment');
  });

  it('keeps filling the end where a fix shows its own field elsewhere', () => {
    const { reader, variant } = profiled();
    const parts = reader.templatePartsOf(TEMPLATE.id);
    const reading = reader.readingsOf(variant)?.readings[0];
    const pair = reading?.pairs.find((each) => each.label === 'ethos');
    if (!parts || !reading || !pair) throw new Error('The first statblock prints no ethos.');
    const next = boundTo(variant, { reading, piece: { kind: 'pair', pair }, key: 'type', value: 'Lawful', text: 'Lawful', beside: {}, at: null, siblings: [] }, parts);
    expect(next && [...filledBy(kindLine(next))]).toEqual(['alignment']);
  });

  it('unbinds the end from the slot and leaves the slot reading its own field', () => {
    const { reader, variant } = profiled();
    const slot = reader.readingsOf(variant)?.readings[0]?.slots[0];
    if (!slot) throw new Error('The first statblock has no kind line.');
    const next = unbound(variant, { kind: 'slot', slot }, 'alignment');
    expect(next && next.slots.map((rule) => [...filledBy(rule)])).toEqual([['type']]);
  });

  it('carries the end shown under another label to every statblock of the kind', () => {
    const { lines } = book();
    const detection = detectRecords(lines);
    const [record] = detection.records;
    if (!record) throw new Error('No statblock was found.');
    const fix = { statblock: recordStatblock(lines, record), key: 'alignment', value: { kind: 'region', words: overEthos(lines) } } as const;
    const step = teachBook(new TeachingBook({ lines, detection, skipped: [], glyphs: inventedGlyphs(lines) }), { boxes: [fix.statblock], answers: [], fixes: [fix] }, [TAIL_PROFILE], [{ json: TEMPLATE }]);
    expect(step.fixes).toEqual([{ fix: 0, reach: 'kind', contradicts: [] }]);
    expect(step.read.statblocks.map((statblock) => [statblock.fields.type, statblock.fields.alignment])).toEqual(KINDS.map((kind, at) => [`Tier ${ADVERSARIES[at]?.tier ?? ''} ${kind.slice(0, kind.lastIndexOf('—'))}`, ETHOS[at]]));
  });

  it('keeps the end where a fix shows the slot\u2019s own field on its line, but not where the value shown holds the end, nor for another field', () => {
    const { reader, variant } = profiled();
    const parts = reader.templatePartsOf(TEMPLATE.id);
    const [reading, ...others] = reader.readingsOf(variant)?.readings ?? [];
    const slot = reading?.slots[0];
    if (!parts || !reading || !slot) throw new Error('The first statblock has no kind line.');
    const siblings = others.map((each) => each.slots[0]?.text ?? '');
    const shown = (key: string, value: string | number, text: string): VariantMapping | null => {
      const line = key === 'type' ? { ...slot, text: value.toString() } : slot;
      return boundTo(variant, { reading: { ...reading, slots: [line] }, piece: { kind: 'slot', slot: line }, key, value, text, beside: {}, siblings, at: null }, parts);
    };
    const own = shown('type', 'Tier 1 Skulk', 'Tier 1 Skulk');
    expect(reader.apply({ variants: own ? [own] : [] }).map((result) => result.fields.alignment?.value)).toEqual(KINDS.map((kind) => kind.slice(kind.lastIndexOf('—') + 1)));
    const whole = shown('type', 'Tier 1 Skulk—Cunning—Fickle', 'Tier 1 Skulk—Cunning—Fickle');
    expect(whole && whole.slots.map((rule) => [...filledBy(rule)])).toEqual([['type']]);
    const tier = shown('tier', 1, '1');
    expect(tier && tier.slots.map((rule) => [...filledBy(rule)])).toEqual([['tier']]);
  });
});
