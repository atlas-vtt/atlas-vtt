import type { FieldKey, FieldValue, StatblockTemplate, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { coerce } from '../../atlasModel/statblocks/values/valueCoercion';
import { compileReader, type PatternReader } from '../align/patternReader';
import type { LabelStats } from '../align/labelVocabulary';
import type { RecordReading } from '../align/readingTypes';
import { joinWords, type JoinWords } from './joinWords';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { VariantMapping } from '../model/bookMapping';
import type { TemplateParts } from '../align/variantContext';
import type { ConfidenceFactor, FieldOrigin } from './fillTypes';
import { DOUBT } from '../../rules/weights';

/**
 * Values on their way to a record result: each with where it came from and whether a second
 * reading agreed (§12.3 "Precision before coverage": a value counts as sure only when two readings
 * agree and every check passes; otherwise it is shown for the GM to check, never guessed).
 */

export interface Draft {
  readonly key: FieldKey;
  readonly value: FieldValue | undefined;
  readonly text: string;
  readonly sources: readonly SpanId[];
  readonly origin: FieldOrigin;
  /** A second reading agreed with the first. */
  readonly agreed: boolean;
  /** Plain sentences: why the value is what it is, and what lowers its confidence. */
  readonly factors: readonly ConfidenceFactor[];
  /** The text did not fit the field's type: kept as printed. */
  readonly misfit?: string;
}

export interface FillContext {
  readonly parts: TemplateParts;
  readonly variant: VariantMapping;
  readonly vocabulary: ReadonlyMap<string, LabelStats>;
  readonly template: StatblockTemplate;
  /** Words the book lists under each field of a joined pattern. */
  readonly joinWords: JoinWords;
  reader(pattern: string): PatternReader | null;
}

export function fillContext(parts: TemplateParts, variant: VariantMapping, vocabulary: ReadonlyMap<string, LabelStats>, readings: readonly RecordReading[] = []): FillContext {
  const readers = new Map<string, PatternReader | null>();
  const reader = (pattern: string): PatternReader | null => {
    if (!readers.has(pattern)) readers.set(pattern, compileReader(pattern, parts.model.fields, parts.model.template.lookups));
    return readers.get(pattern) ?? null;
  };
  return { parts, variant, vocabulary, template: parts.model.template, joinWords: joinWords(readings, variant, reader), reader };
}

/** Text read as a field of its type: the value, or the text kept with the problem. */
export function coerced(field: TemplateField | undefined, text: string): { value: FieldValue | undefined; misfit?: string } {
  if (!field) return { value: text };
  const cleaned = field.type === 'number' || field.type === 'rating' ? text.replace(/^\+/, '').replace(/^[\u2212\u2013]/, '-').replace(/,(?=\d{3}\b)/g, '') : text;
  const result = coerce(field.type, cleaned, field);
  if (!result.ok) return { value: text, misfit: result.problem };
  return { value: field.type === 'pairs' ? pairKeys(result.value) : result.value };
}

/** Pair names as templates key them ("Sleight of Hand" → `sleight_of_hand`), as Scores columns read them. */
function pairKeys(value: FieldValue | undefined): FieldValue | undefined {
  if (!Array.isArray(value)) return value;
  return value.map((item) => (item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).map(([key, number]) => [key.trim().toLowerCase().replace(/\s+/g, '_'), number]))
    : item));
}

export class Drafts {
  private readonly byKey = new Map<FieldKey, Draft>();
  readonly conflicts = new Set<FieldKey>();

  /** Keeps the first value of a field; a second one makes both readings doubtful. */
  put(draft: Draft): void {
    const known = this.byKey.get(draft.key);
    if (!known) {
      this.byKey.set(draft.key, draft);
      return;
    }
    if (JSON.stringify(known.value) === JSON.stringify(draft.value)) return;
    this.conflicts.add(draft.key);
    this.byKey.set(draft.key, { ...known, agreed: false, factors: [...known.factors, { sentence: `The record prints this field twice: "${known.text}" and "${draft.text}".`, effect: DOUBT }] });
  }

  /** Puts a field's value in place of the one it had. */
  replace(draft: Draft): void {
    this.byKey.set(draft.key, draft);
  }

  has(key: FieldKey): boolean {
    return this.byKey.has(key);
  }

  get(key: FieldKey): Draft | undefined {
    return this.byKey.get(key);
  }

  all(): Draft[] {
    return [...this.byKey.values()];
  }
}
