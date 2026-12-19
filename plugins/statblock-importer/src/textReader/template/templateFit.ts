import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import type { LabelStats } from '../align/labelVocabulary';
import type { RecordReading } from '../align/readingTypes';
import type { VariantMapping } from '../model/bookMapping';
import { filledBy } from '../model/ruleFields';
import { descriptionField, type TemplateParts } from '../align/variantContext';
import { LABEL_RECORD_SHARE, MAJORITY } from '../../rules/thresholds';
import { entryLabelScore, EXACT, nameScore } from '../align/fieldLexicon';

/**
 * What a template reads of a kind of statblock (§6.4), from the reading itself: every label,
 * score slot, section head, stat-line rest and free text the records hold, each with the field the
 * book mapping sends it to (none where the template has no place for it), and the fields the
 * template offers that nothing fills. The Template step's ranking and its "Reads N of M fields"
 * line both come from here, so the line says what the reading then does.
 */

export interface FitItem {
  /** Normalised label, score slot or head; `_rest` and `_free` for the stat line's rest and the free text. */
  readonly key: string;
  readonly printed: string;
  /** Records of the reading that hold it. */
  readonly records: number;
  readonly field: FieldKey | null;
  /** How exactly the printed words name the field (`nameScore`: its own label or key 1, a synonym 0.95, word overlap less), 1 for unnamed text, 0 without a field. */
  readonly quality: number;
  /** Named in the "Reads N of M fields" line (labels, score slots, section heads). */
  readonly named: boolean;
}

export interface TemplateFit {
  readonly templateId: string;
  readonly records: number;
  readonly items: readonly FitItem[];
  /** Fields of the template no item fills (name, images and lists aside). */
  readonly unused: readonly FieldKey[];
}

/** Fields no reading leaves empty: an image, and a list, of which a statblock may print none (no reactions, no spells). */
const NEVER_UNUSED: ReadonlySet<string> = new Set(['image', 'entries', 'spells']);

interface Tally {
  printed: string;
  records: number;
  field: FieldKey | null;
  quality: number;
  named: boolean;
}

/** A section head as a heading reads ("bonus actions" → "Bonus actions"); heads are kept normalised. */
function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A label that counts for the fit: one the mapping sends to a field, or one the alignment would
 * weigh (`LABEL_RECORD_SHARE` of the records, not mostly a one-off styled lead). A name printed with
 * a colon in two rules examples is no field the template lacks.
 */
function counts(stats: LabelStats, records: number, field: FieldKey | null): boolean {
  if (field) return true;
  return stats.records >= Math.max(2, LABEL_RECORD_SHARE * records) && stats.rare <= MAJORITY * stats.records;
}

export function templateFit(readings: readonly RecordReading[], vocabulary: ReadonlyMap<string, LabelStats>, mapping: VariantMapping, parts: TemplateParts): TemplateFit {
  const items = new Map<string, Tally>();
  const slotField = new Map(parts.model.scores.flatMap((table) => table.slots.flatMap((slot) => [[slot.toLowerCase(), table.field], [slot.toLowerCase().slice(0, 3), table.field]] as const)));
  const description = mapping.freeText?.field ?? descriptionField(parts);
  const named = (words: string, field: FieldKey | null): number => {
    if (!field) return 0;
    const lexicon = parts.lexicon.get(field) ?? new Map<string, number>();
    return parts.model.fields.get(field)?.type === 'entries' ? entryLabelScore(words, lexicon) : nameScore(words, lexicon);
  };
  for (const reading of readings) {
    const seen = new Set<string>();
    const once = (key: string, printed: string, field: FieldKey | null, quality: number, isNamed: boolean): void => {
      if (seen.has(key)) return;
      seen.add(key);
      const tally = items.get(key) ?? { printed, records: 0, field, quality: field ? quality : 0, named: isNamed };
      tally.records++;
      items.set(key, tally);
    };
    for (const pair of reading.pairs) {
      if (pair.label === '_rest') {
        once('_rest', pair.printed, mapping.restField, EXACT, false);
        continue;
      }
      const stats = vocabulary.get(pair.label);
      const slot = slotField.get(pair.label);
      const field = slot ?? mapping.labels.find((rule) => rule.label === pair.label)?.field ?? null;
      if (!stats || !counts(stats, readings.length, field)) continue;
      once(pair.label, stats.printed, field, slot ? EXACT : named(pair.label, field), true);
    }
    for (const cell of reading.cells) once(cell.label, cell.label.toUpperCase(), slotField.get(cell.label) ?? null, EXACT, true);
    for (const entry of reading.entries) {
      const field = mapping.entries.find((rule) => rule.head === entry.head)?.field ?? null;
      if (entry.head === null) once('_entries', 'entries', field, EXACT, false);
      else once(entry.head, sentenceCase(entry.head), field, named(entry.head, field), true);
    }
    if (reading.free.length) once('_free', 'free text', description, EXACT, false);
  }
  const filled = new Set<FieldKey>(['name']);
  for (const tally of items.values()) {
    if (!tally.field) continue;
    filled.add(tally.field);
    for (const key of parts.readers.get(tally.field)?.fields ?? []) filled.add(key);
  }
  for (const rule of mapping.slots) for (const key of filledBy(rule)) filled.add(key);
  const unused = parts.model.order.filter((key) => !filled.has(key) && !NEVER_UNUSED.has(parts.model.fields.get(key)?.type ?? 'image'));
  return {
    templateId: parts.model.template.id,
    records: readings.length,
    items: [...items].map(([key, tally]) => ({ key, ...tally })),
    unused,
  };
}

/** What the book holds and what of it the template reads, each item weighed by the share of records holding it and, read, by how exactly the template names it. */
function weighed(fit: TemplateFit): { readonly read: number; readonly all: number } {
  let read = 0;
  let all = 0;
  for (const item of fit.items) {
    const weight = item.records / Math.max(1, fit.records);
    all += weight;
    read += weight * item.quality;
  }
  return { read, all };
}

/**
 * How much of what the book prints a template reads (§6.4). A template earns its rank by giving
 * the book's labels and heads a home under the book's own words; a field it leaves empty costs the
 * book nothing, so emptiness only breaks a tie (`tightness`).
 */
export function fitScore(fit: TemplateFit): number {
  const { read, all } = weighed(fit);
  return all > 0 ? read / all : 0;
}

/** What the template reads against what the book holds and the fields nothing fills (a weighted Jaccard): of two templates that read the same, the one with fewer empty fields. */
export function tightness(fit: TemplateFit): number {
  const { read, all } = weighed(fit);
  const union = all + fit.unused.length;
  return union > 0 ? read / union : 0;
}
