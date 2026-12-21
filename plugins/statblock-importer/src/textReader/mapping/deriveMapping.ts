import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import { alignLabels } from '../align/alignLabels';
import { entryStyle } from '../align/entryStyle';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import type { RecordReading } from '../align/readingTypes';
import type { RecordReadings } from '../align/recordReadings';
import type { BookLine, Detection, StatRecord, Variant } from '../../detect/detectTypes';
import type { EntryRule, RareLabelRule, SlotRule, VariantMapping } from '../model/bookMapping';
import { descriptionField, readingRules, readVariant, type TemplateParts, type VariantReadings } from '../align/variantContext';
import { MAJORITY } from '../../rules/thresholds';

/**
 * The book mapping from rules alone (§6.5), before any example: labels aligned to fields, slot
 * lines read by the template's anchored patterns where they match at one place, an italic lede
 * as the description, section heads to entries fields, and rare labels read by a line pattern.
 */

/** A rule taken from the records holds in at least half of the records where its place exists. */
const RULE_SHARE = MAJORITY;

function slotRules(readings: readonly RecordReading[], parts: TemplateParts): SlotRule[] {
  const rules: SlotRule[] = [];
  for (const reader of parts.lineReaders) {
    const places = new Map<string, number>();
    let present = 0;
    for (const reading of readings) {
      const hit = reading.slots.find((slot) => reader.read(slot.text) !== null);
      if (!hit) continue;
      present++;
      places.set(`${hit.look}\u0000${hit.nth}`, (places.get(`${hit.look}\u0000${hit.nth}`) ?? 0) + 1);
    }
    const [place, count] = [...places].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (!count || count < RULE_SHARE * present || present < RULE_SHARE * readings.length) continue;
    const [look = '', nth = '0'] = place.split('\u0000');
    rules.push({ look, nth: Number(nth), reader: reader.pattern, source: 'rules' });
  }
  return rules;
}

function descriptionLook(readings: readonly RecordReading[], slots: readonly SlotRule[]): string | null {
  const counts = new Map<string, number>();
  for (const reading of readings) {
    const looks = new Set(reading.slots.filter((slot) => slot.italic && !slots.some((rule) => rule.look === slot.look && rule.nth === slot.nth)).map((slot) => slot.look));
    for (const look of looks) counts.set(look, (counts.get(look) ?? 0) + 1);
  }
  const [look, count] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return look !== null && count >= RULE_SHARE * readings.length ? look : null;
}

/**
 * Free text after the stat lines as the description, by rule: where most records follow their stat
 * lines with a bulleted list that no label or entry takes, that list is the book's description, a
 * second reading beside "the text no label or entry took" (Cairn). Plain paragraphs there are no
 * such sign: they are as often the write-up around a statblock (two books of the corpus), so they wait for
 * an example. Not where the description has a look of its own (a lede).
 */
function freeTextRule(readings: readonly RecordReading[], parts: TemplateParts, lede: string | null): VariantMapping['freeText'] {
  const field = descriptionField(parts);
  if (!field || lede !== null) return null;
  const listed = readings.filter((reading) => reading.free.length > 0 && reading.free.every((part) => part.bullet)).length;
  return listed > RULE_SHARE * readings.length ? { field, bullet: true, source: 'rules' } : null;
}

function entryRules(readings: readonly RecordReading[], parts: TemplateParts): EntryRule[] {
  const heads = new Set<string | null>();
  for (const reading of readings) for (const entry of reading.entries) heads.add(entry.head);
  const fields = parts.model.entries;
  return [...heads].map((head): EntryRule => {
    if (head === null) {
      const traits = fields.find((key) => parts.model.fields.get(key)?.meaning === 'traits') ?? (fields.length === 1 ? fields[0] : undefined);
      return { head, field: traits ?? fields[0] ?? null, source: 'rules' };
    }
    let best: FieldKey | null = null;
    let bestScore = 0;
    for (const key of fields) {
      const score = nameScore(head, parts.lexicon.get(key) ?? new Map());
      if (score > bestScore) [best, bestScore] = [key, score];
    }
    return { head, field: bestScore >= SYNONYM ? best : null, source: 'rules' };
  });
}

/** Labels no field takes whose own text is a value: a one-off weapon name, or one repeated ("Claws"). */
function rareLabelRules(readings: readonly RecordReading[], parts: TemplateParts, mapped: ReadonlySet<string>): RareLabelRule[] {
  const rules: RareLabelRule[] = [];
  // Only a pattern that opens with a field and a colon reads a label's own text as a value.
  for (const reader of parts.lineReaders.filter((candidate) => /^\{[^}]+\}:/.test(candidate.pattern))) {
    const before = new Map<string | null, number>();
    let hits = 0;
    for (const reading of readings) {
      const index = reading.pairs.findIndex((pair) => !mapped.has(pair.label) && reader.read(`${pair.printed}: ${pair.value}`) !== null);
      if (index < 0) continue;
      hits++;
      const after = reading.pairs[index - 1]?.label ?? null;
      before.set(after, (before.get(after) ?? 0) + 1);
    }
    if (hits < RULE_SHARE * readings.length) continue;
    const [after] = [...before].sort((a, b) => b[1] - a[1])[0] ?? [null];
    rules.push({ after: after ?? null, reader: reader.pattern, source: 'rules' });
  }
  return rules;
}

export interface DerivedVariant {
  readonly mapping: VariantMapping;
  readonly readings: VariantReadings;
}

export function deriveVariant(lines: readonly BookLine[], detection: Detection, variant: Variant, records: readonly StatRecord[], templateId: string, parts: TemplateParts, memo?: RecordReadings): DerivedVariant {
  const base: VariantMapping = {
    id: variant.id, shape: variant.shape, templateId, start: variant.start, labels: [], slots: [], entries: [], rareLabels: [],
    descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: true, skipped: !variant.statblock,
  };
  const entryLook = variant.shape === 'block' ? entryStyle(lines, records, new Set([...detection.labels.lead, ...detection.labels.beside])) : null;
  let readings = readVariant(lines, records, readingRules(detection, { ...base, entryLook }, parts), memo);
  // Where most labels are styled, words beside numbers inside values ("Passive Perception 20") are no labels.
  const pairs = readings.readings.flatMap((reading) => reading.pairs).filter((pair) => !parts.scoreLabels.has(pair.label));
  const besideLabels = pairs.filter((pair) => pair.beside).length > pairs.filter((pair) => !pair.beside).length;
  if (!besideLabels) readings = readVariant(lines, records, readingRules(detection, { ...base, entryLook, besideLabels }, parts), memo);
  const labels = alignLabels({ vocabulary: readings.vocabulary, records: records.length, model: parts.model, lexicon: parts.lexicon, readers: parts.readers, scoreLabels: parts.scoreLabels });
  const slots = slotRules(readings.readings, parts);
  const lede = descriptionField(parts) ? descriptionLook(readings.readings, slots) : null;
  return {
    mapping: {
      ...base,
      entryLook,
      besideLabels,
      labels: labels.filter((rule) => rule.label !== '_rest'),
      slots,
      entries: entryRules(readings.readings, parts),
      rareLabels: rareLabelRules(readings.readings, parts, new Set(labels.filter((rule) => rule.field).map((rule) => rule.label))),
      descriptionLook: lede,
      freeText: freeTextRule(readings.readings, parts, lede),
      restField: labels.find((rule) => rule.label === '_rest')?.field ?? null,
    },
    readings,
  };
}
