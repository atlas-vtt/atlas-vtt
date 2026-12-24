import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import { END, START, usualPlace, usualShape } from '../align/labelVocabulary';
import type { LabelPair, RecordReading } from '../align/readingTypes';
import { runsOn } from '../align/valueShape';
import type { SpanId } from '../../pipeline/analysisTypes';
import { coerced, type Drafts, type FillContext } from './drafts';
import { cutText } from './valueCut';
import { entryValue } from './fillEntries';
import { joinFieldOf } from './joinWords';
import { lineShape } from './lineShape';
import type { SlotRule } from '../model/bookMapping';
import { DOUBT } from '../../rules/weights';

/**
 * Label pairs to fields (§6.6). Reading one is the label rule; reading two is the template's
 * pattern reader where the field's block has one (its derived parts checked), else the book's
 * position for the label (its usual neighbours). A value whose reader fails goes whole to the
 * label's field and is flagged; one that does not fit its type is kept as printed and flagged.
 * A label bound to a list field gives one entry of that list, named as printed.
 */

interface Listed {
  readonly items: FieldValue[];
  readonly sources: SpanId[];
  readonly texts: string[];
  readonly labels: string[];
  placed: boolean;
}

function neighbours(pairs: readonly LabelPair[], index: number): { before: string; after: string } {
  return { before: pairs[index - 1]?.label ?? START, after: pairs[index + 1]?.label ?? END };
}

/**
 * `drop`: fields the pattern captures that it fills no more. `dropped`: the text is the lone part of a joined pattern
 * that belongs to a dropped field, so no field takes it.
 */
function readWithPattern(context: FillContext, drafts: Drafts, pattern: string, text: string, sources: readonly SpanId[], placed: boolean, labelSentence: string, drop: readonly FieldKey[] = []): 'read' | 'unread' | 'dropped' {
  const reader = context.reader(pattern);
  const read = reader?.read(text) ?? null;
  if (!read) return 'unread';
  if (read.ambiguous && reader) {
    const [only] = Object.keys(read.values);
    const owner = only ? joinFieldOf(text, reader.fields, context.joinWords) : null;
    if (owner && drop.includes(owner)) return 'dropped';
    if (owner && only) {
      const field = context.parts.model.fields.get(owner);
      drafts.put({
        key: owner, value: coerced(field, text).value, text, sources, origin: 'label', agreed: true,
        factors: [{ sentence: labelSentence, effect: 1 }, { sentence: `This book lists every word of "${text}" under ${field?.label ?? owner} elsewhere.`, effect: 1 }],
      });
      return 'read';
    }
  }
  for (const [key, value] of Object.entries(read.values)) {
    if (drop.includes(key)) continue;
    const factors = [{ sentence: labelSentence, effect: 1 }];
    if (read.ambiguous) factors.push({ sentence: `"${text}" has one part where the template's pattern "${pattern}" has two: which field it belongs to is not certain.`, effect: DOUBT });
    else if (read.derived && !read.checked) factors.push({ sentence: `Worked out again, the template's pattern "${pattern}" does not give "${text}".`, effect: DOUBT });
    else factors.push({ sentence: `It reads as the template's pattern "${pattern}".`, effect: 1 });
    if (!placed) factors.push({ sentence: 'It is not where this book usually puts it.', effect: DOUBT });
    drafts.put({ key, value, text: read.texts[key] ?? text, sources, origin: 'label', agreed: read.checked && !read.ambiguous, factors });
  }
  return 'read';
}

/**
 * The last sentence of a value when it is shaped like one of the book's slot lines with marks of
 * their own ("Small Fairy—Sentient—Neutral" after a Speech value): the next line ran in.
 */
function endsInSlotLine(value: string, slots: readonly SlotRule[]): string | null {
  const tail = value.split(/(?<=[.!?])\s+/).at(-1)?.trim() ?? '';
  if (!tail || tail === value.trim()) return null;
  const shape = lineShape(tail);
  return slots.some((rule) => rule.shape !== undefined && !rule.shape.endsWith('|') && rule.shape === shape) ? tail : null;
}

/**
 * A list's entries read from labels are sure only where the label names the list outright (not by a
 * shortened name) and each text reads whole: it ends a sentence and holds no other lead-in.
 */
function putListed(context: FillContext, drafts: Drafts, key: FieldKey, into: Listed): void {
  const words = context.parts.lexicon.get(key) ?? new Map<string, number>();
  const named = into.labels.every((label) => nameScore(label, words) >= SYNONYM);
  const whole = into.texts.every((text) => /[.!?)]["\u201d\u2019]?$/.test(text.trim()) && !runsOn(text));
  drafts.put({
    key, value: into.items, text: into.texts.join('\n'), sources: into.sources, origin: 'label', agreed: into.placed && named && whole,
    factors: [
      named ? { sentence: 'Its label names this list.', effect: 1 } : { sentence: 'Its label is a short form of this list\u2019s name: the text after it is taken as one entry.', effect: DOUBT },
      into.placed ? { sentence: 'It is where this book puts it in its other statblocks.', effect: 1 } : { sentence: 'It is not where this book usually puts it.', effect: DOUBT },
      ...(whole ? [] : [{ sentence: 'Its text stops before its sentence ends, or runs on into another part.', effect: DOUBT }]),
    ],
  });
}

export function fillLabels(context: FillContext, reading: RecordReading, drafts: Drafts, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  const rules = new Map(context.variant.labels.map((rule) => [rule.label, rule]));
  const listed = new Map<FieldKey, Listed>();
  reading.pairs.forEach((pair, index) => {
    // Score slots ("Str 21 +5 +5") are read by the score table.
    if (context.parts.scoreLabels.has(pair.label) && context.parts.model.scores.length) return;
    const { before, after } = neighbours(reading.pairs, index);
    if (pair.label === '_rest' && context.variant.restField) {
      const field = context.parts.model.fields.get(context.variant.restField);
      drafts.put({
        key: context.variant.restField, value: coerced(field, pair.value).value, text: pair.value, sources: pair.spans, origin: 'label',
        agreed: usualPlace(context.vocabulary.get('_rest'), before, after),
        factors: [{ sentence: 'It is what the stat line holds after its numbered labels.', effect: 1 }],
      });
      return;
    }
    const rule = rules.get(pair.label);
    if (!rule?.field) {
      const rare = context.variant.rareLabels.find((entry) => entry.after === null || entry.after === before);
      if (rare && readWithPattern(context, drafts, rare.reader, `${pair.printed}: ${pair.value}`, pair.spans, rare.after === before, `"${pair.printed}" is the name this book prints before ": ".`) === 'read') return;
    }
    if (!rule?.field) {
      unmapped(pair.spans, `${pair.printed}: ${pair.value}`);
      return;
    }
    const key: FieldKey = rule.field;
    const placed = usualPlace(context.vocabulary.get(pair.label), before, after);
    const field = context.parts.model.fields.get(key);
    if (field?.type === 'entries') {
      const into = listed.get(key) ?? { items: [], sources: [], texts: [], labels: [], placed: true };
      into.items.push(entryValue(context, key, pair.printed, pair.value));
      into.sources.push(...pair.spans);
      into.texts.push(pair.value);
      into.labels.push(pair.label);
      into.placed &&= placed;
      listed.set(key, into);
      return;
    }
    const labelSentence = rule.source === 'rules' ? `The label "${pair.printed}" names this field.`
      : rule.source === 'profile' ? `"${pair.printed}" goes here in this known layout.` : `"${pair.printed}" goes here, as you showed.`;
    if (rule.cut) {
      const text = cutText(pair.value, rule.cut, field?.type);
      if (text === null) unmapped(pair.spans, `${pair.printed}: ${pair.value}`);
      else drafts.put({ key, ...coerced(field, text), text, sources: pair.spans, origin: 'label', agreed: placed, factors: [{ sentence: labelSentence, effect: 1 }, { sentence: `It is the part of "${pair.value}" you showed.`, effect: 1 }] });
      return;
    }
    const pattern = rule.reader ? readWithPattern(context, drafts, rule.reader, pair.value, pair.spans, placed, labelSentence, rule.drop) : 'unread';
    if (pattern === 'read') return;
    if (pattern === 'dropped' || rule.drop?.includes(key)) {
      unmapped(pair.spans, `${pair.printed}: ${pair.value}`);
      return;
    }
    const { value, misfit } = coerced(field, pair.value);
    const shaped = usualShape(context.vocabulary.get(pair.label), pair.value);
    const factors = [{ sentence: labelSentence, effect: Math.max(DOUBT, Math.min(1, rule.score)) }];
    if (rule.reader) factors.push({ sentence: `"${pair.value}" does not read as the template's pattern "${rule.reader}".`, effect: DOUBT });
    factors.push(placed ? { sentence: 'It is where this book puts it in its other statblocks.', effect: 1 } : { sentence: 'It is not where this book usually puts it.', effect: DOUBT });
    if (!shaped) factors.push({ sentence: `"${pair.value}" is shaped unlike this label's values in the other statblocks: it may run into the next part.`, effect: DOUBT });
    const slotTail = endsInSlotLine(pair.value, context.variant.slots);
    if (slotTail) factors.push({ sentence: `It ends in "${slotTail}", set like a line this book prints on its own: two parts may have run together.`, effect: DOUBT });
    drafts.put({ key, value, text: pair.value, sources: pair.spans, origin: 'label', agreed: placed && shaped && !rule.reader && !slotTail, factors, ...(misfit ? { misfit } : {}) });
  });
  for (const [key, into] of listed) putListed(context, drafts, key, into);
}
