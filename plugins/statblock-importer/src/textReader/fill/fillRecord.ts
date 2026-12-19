import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { valueMisfit } from '../../atlasModel/statblocks/values/valueFit';
import type { RecordReading } from '../align/readingTypes';
import type { StatRecord } from '../../detect/detectTypes';
import { normKey } from '../../detect/textNorm';
import type { SpanId } from '../../pipeline/analysisTypes';
import { bucketOf, fieldConfidence, recordConfidence } from './confidence';
import { coerced, Drafts, type Draft, type FillContext } from './drafts';
import { fillEntries } from './fillEntries';
import { fillLabels } from './fillLabels';
import { fillScores } from './fillScores';
import { fillSlots } from './fillSlots';
import { settleTypedValues } from './typedValues';
import { putHeadingRatings, readHeading } from './headingRating';
import type { AttentionReason, ConfidenceFactor, FieldCandidate, RecordResult } from './fillTypes';
import { cutValue, hitDiceCheck, holdsLabel } from './systemChecks';
import { descriptionField, type TemplateParts } from '../align/variantContext';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import { DOUBT, MISFIT } from '../../rules/weights';

/**
 * One record through the book mapping (§6.6): name, slots, labels, scores, entries, then the
 * checks. Each value keeps its source spans; a value is `ok` only when two readings agreed and
 * every check passed, otherwise `check` (or `misfit` where it does not fit its type).
 */

export interface RecordFacts {
  /** Fields this variant usually fills (≥ `NEARLY_ALWAYS` of its records). */
  readonly usualFields: ReadonlySet<FieldKey>;
  /** Labels this variant usually prints. */
  readonly usualLabels: ReadonlySet<string>;
  /** Names (`normKey`) two or more of this variant's records were read with: a heading they print, not a name, as a kind names each statblock once. */
  readonly sharedNames: ReadonlySet<string>;
}

/** Private-use code points: glyphs a font draws for itself, which no remap has turned into text yet. */
const PRIVATE_USE = /[\ue000-\uf8ff]/u;

function candidate(draft: Draft, extra: readonly ConfidenceFactor[], context: FillContext): FieldCandidate {
  const field = context.parts.model.fields.get(draft.key);
  const fit = field ? valueMisfit(field, draft.value) : null;
  const factors = [...draft.factors, ...extra];
  if (draft.misfit) factors.push({ sentence: draft.misfit, effect: MISFIT });
  const failed = extra.some((factor) => factor.effect < 1);
  const status = draft.misfit || fit ? 'misfit' : draft.agreed && !failed ? 'ok' : 'check';
  return {
    key: draft.key, value: draft.value, sourceText: draft.text, sources: draft.sources, origin: draft.origin, status,
    confidence: fieldConfidence(factors, draft.agreed && !failed && status === 'ok'), factors,
    ...(fit ? { misfit: fit } : {}),
  };
}

/** A count printed before the name goes to the template's number-appearing field; with none, it is left for the GM. */
function fillCount(context: FillContext, reading: RecordReading, count: string, drafts: Drafts, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  const key = context.parts.model.order.find((field) => nameScore('number appearing', context.parts.lexicon.get(field) ?? new Map()) >= SYNONYM);
  if (!key) {
    unmapped([], count);
    return;
  }
  drafts.put({
    key, value: coerced(context.parts.model.fields.get(key), count).value, text: count, sources: reading.nameSpans, origin: 'slot', agreed: false,
    factors: [{ sentence: 'It stands before the name, as a count stands before other names of this kind.', effect: 1 }],
  });
}

/** Words before a colon, at most this many, may be a field's label. */
const LABEL_WORDS = 4;

/** Per template, every word its lexicon names a field by: a label names a field as surely as a synonym only by one of these (`nameScore`). */
const fieldNames = new WeakMap<TemplateParts, ReadonlyMap<string, FieldKey>>();

/** Each word the template names a field by, and the field: the first of the template's order where two share one. */
function namesOf(parts: TemplateParts): ReadonlyMap<string, FieldKey> {
  const known = fieldNames.get(parts);
  if (known) return known;
  const names = new Map<string, FieldKey>();
  for (const [key, words] of parts.lexicon) for (const [word, score] of words) if (score >= SYNONYM && !names.has(word)) names.set(word, key);
  fieldNames.set(parts, names);
  return names;
}

/**
 * The field of the template the label a text opens with names ("Speed: 40 ft."); `null` where it opens with none, or
 * with one the book's layout, an example or a fix says fills no field (a guess of the reader's own may be wrong).
 */
export function namedKey(context: FillContext, text: string): FieldKey | null {
  const label = /^([^:]{1,40}):\s/u.exec(text)?.[1]?.trim();
  if (label === undefined || label.split(/\s+/).length > LABEL_WORDS) return null;
  const said = context.variant.labels.some((rule) => rule.label === normKey(label) && rule.field === null && rule.source !== 'rules');
  return said ? null : (namesOf(context.parts).get(normKey(label)) ?? null);
}

/** A field the record does not fill, and why it should. */
function missing(key: FieldKey, sentence: string): FieldCandidate {
  return { key, value: undefined, sourceText: '', sources: [], origin: 'label', status: 'missing', confidence: 0, factors: [{ sentence, effect: 0 }] };
}

export function fillRecord(context: FillContext, record: StatRecord, reading: RecordReading, facts: RecordFacts): RecordResult {
  const drafts = new Drafts();
  const unmappedSpans: SpanId[] = [];
  const unmappedText: string[] = [];
  const unmapped = (spans: readonly SpanId[], text: string): void => {
    unmappedSpans.push(...spans);
    if (text.trim()) unmappedText.push(text.trim());
  };
  const { name, ratings } = readHeading(context.parts, reading);
  if (context.parts.model.fields.has('name')) {
    // "GingerbreadCharm": two words of the name set without a space between them.
    const glued = /\p{Ll}\p{Lu}\p{Ll}/u.test(name);
    const shared = facts.sharedNames.has(normKey(name));
    drafts.put({
      key: 'name', value: name, text: name, sources: reading.nameSpans, origin: 'slot', agreed: !glued && !shared,
      factors: [
        { sentence: 'It is set in this book\u2019s name style, above the stat lines.', effect: 1 },
        ...(glued ? [{ sentence: `"${name}" may hold two words without a space between them.`, effect: DOUBT }] : []),
        ...(shared ? [{ sentence: `Several statblocks of this kind are read with the name "${name}": it may be a heading they print.`, effect: DOUBT }] : []),
      ],
    });
  }
  if (reading.nameCount) fillCount(context, reading, reading.nameCount, drafts, unmapped);
  fillSlots(context, reading, drafts, unmapped);
  fillLabels(context, reading, drafts, unmapped);
  fillScores(context, reading, drafts);
  fillEntries(context, reading, drafts, unmapped);
  putHeadingRatings(context, reading, ratings, drafts);
  settleTypedValues(context, drafts, unmapped);
  const values = new Map<FieldKey, FieldValue | undefined>(drafts.all().map((draft) => [draft.key, draft.value]));
  const checks = hitDiceCheck(values, context.parts.model.fields);
  const labels = context.variant.labels.flatMap((rule) => (rule.fieldOrder ? [] : [{ label: rule.label, printed: rule.printed }]));
  const description = descriptionField(context.parts);
  const fields: Record<FieldKey, FieldCandidate> = {};
  for (const draft of drafts.all()) {
    const extra: ConfidenceFactor[] = [];
    const check = checks.get(draft.key);
    if (check) extra.push(check);
    const type = context.parts.model.fields.get(draft.key)?.type;
    const merged = (type === 'text' || type === 'markdown') && typeof draft.value === 'string' ? holdsLabel(draft.value, labels) : null;
    if (merged) extra.push({ sentence: `It holds "${merged}", another label of this book: two values may have run together.`, effect: DOUBT });
    const cut = (type === 'text' || type === 'markdown') && typeof draft.value === 'string' ? cutValue(draft.value, draft.key === description) : null;
    if (cut) extra.push({ sentence: cut, effect: DOUBT });
    // A glyph the book's font draws for itself, not yet matched to a character, is never written as it is (§6.2).
    if (PRIVATE_USE.test(JSON.stringify(draft.value) ?? '')) extra.push({ sentence: 'It holds a sign this book\u2019s font draws for itself; which character it stands for is not known yet.', effect: MISFIT });
    fields[draft.key] = candidate(draft, extra, context);
  }
  for (const key of facts.usualFields) {
    if (!fields[key]) fields[key] = missing(key, 'Most statblocks of this kind fill this field; this one does not.');
  }
  const named = unmappedText.flatMap((text) => {
    const key = namedKey(context, text);
    return key === null ? [] : [{ text, key }];
  });
  // Missing, the field is one teaching asks about (`nextCheck`), so the line leads the user to it.
  for (const { text, key } of named) if (!fields[key]) fields[key] = missing(key, `A line no field took names it: "${text}".`);
  const list = Object.values(fields);
  const held = new Set(reading.pairs.map((pair) => pair.label).filter((label) => facts.usualLabels.has(label))).size;
  const share = facts.usualLabels.size ? held / facts.usualLabels.size : 1;
  const confidence = recordConfidence(list, share, unmappedText.length > 0);
  const attention = new Set<AttentionReason>();
  if (list.some((field) => field.status === 'misfit')) attention.add('misfit');
  if (list.some((field) => field.status === 'missing')) attention.add('missing-field');
  if (unmappedText.length) attention.add('unmapped-text');
  if (list.some((field) => field.status === 'check')) attention.add('low-confidence');
  return {
    record: record.id, key: record.key, variant: record.variant, name: typeof fields.name?.value === 'string' ? fields.name.value : name, fields, unmapped: unmappedSpans, unmappedText,
    leftOut: named.map((each) => each.text),
    confidence, attention: [...attention], bucket: bucketOf(confidence, list),
  };
}
