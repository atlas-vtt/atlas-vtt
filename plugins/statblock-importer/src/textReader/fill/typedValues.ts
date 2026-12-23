import type { FieldKey, FieldType, FieldValue, TemplateField } from '../../atlasModel/statblocks/model/templateTypes';
import { diceAverage } from '../../atlasModel/statblocks/values/diceNotation';
import { valueMisfit } from '../../atlasModel/statblocks/values/valueFit';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import { DICE, NUMBER, RATING } from '../align/patternReader';
import type { SpanId } from '../../pipeline/analysisTypes';
import { coerced, type Draft, type Drafts, type FillContext } from './drafts';
import { DOUBT } from '../../rules/weights';

/**
 * A field whose type allows one value (a number, a rating, dice) holds only that value. Books run a
 * note on after it ("15 (natural armor)", "52 (7d8 + 21)", "10; Weaknesses cold iron 2"), and a value
 * read whole as text is wrong where the value at its start is right. The rest goes where the
 * template says: into the field's own pattern, to a field it names, or else aside for the GM.
 * Hit points printed after the dice they are the average of ("4d8 (18)") are that number, the dice put
 * into the template's hit dice. Where no value of the type opens the
 * text, or the rest qualifies the value, the text stays as printed and is flagged as before.
 */

const TOKENS: Partial<Record<FieldType, string>> = { number: NUMBER, rating: RATING, dice: DICE };
/** A value ends at a space, a bracket or punctuation; a letter or digit after it means it is no value. */
const VALUE_END = String.raw`(?=$|[\s;,.:(/—])`;
/** Words a field name may run to at the head of the rest ("Weaknesses", "Damage Threshold"). */
const NAME_WORDS = 3;

export interface TypedLead {
  /** The value's text as printed at the start. */
  readonly text: string;
  readonly value: FieldValue;
  /** What follows it, separators trimmed. */
  readonly rest: string;
  /** A semicolon sets the rest apart as another part of the statblock. */
  readonly parted: boolean;
}

/**
 * The value of the field's type at the start of `text`, or null where the text opens with none. A
 * rest that opens with a closing bracket means the value swallowed the bracket's start ("136)" for
 * "13 (6)"): no value is read from it.
 */
export function typedLead(field: TemplateField, text: string): TypedLead | null {
  const token = TOKENS[field.type];
  if (!token) return null;
  const match = new RegExp(`^\\s*(${token})${VALUE_END}`, 'iu').exec(text);
  const lead = match?.[1];
  if (!match || !lead) return null;
  const after = text.slice(match[0].length);
  const rest = after.replace(/^[\s;,.:—]+/u, '').trim();
  if (/^[)\]]/.test(rest)) return null;
  const read = coerced(field, lead.trim());
  if (read.misfit || read.value === undefined) return null;
  return { text: lead.trim(), value: read.value, rest, parted: /^\s*;/.test(after) };
}

/** The bracketed part the rest opens with, its brackets matched, or null. */
export function openingBracket(rest: string): string | null {
  if (!rest.startsWith('(')) return null;
  let depth = 0;
  for (let index = 0; index < rest.length; index++) {
    if (rest[index] === '(') depth++;
    else if (rest[index] === ')' && --depth === 0) return rest.slice(0, index + 1);
  }
  return null;
}

/** A field without a value yet whose name the rest opens with, and the text after that name. */
function namedSibling(context: FillContext, drafts: Drafts, own: FieldKey, rest: string): { key: FieldKey; text: string } | null {
  const words = rest.split(/\s+/);
  for (let count = Math.min(NAME_WORDS, words.length - 1); count >= 1; count--) {
    const name = words.slice(0, count).join(' ').replace(/:$/, '');
    if (!/^\p{L}/u.test(name)) continue;
    const key = context.parts.model.order.find((field) => field !== own && !drafts.has(field) && nameScore(name, context.parts.lexicon.get(field) ?? new Map()) >= SYNONYM);
    const text = words.slice(count).join(' ').replace(/^:\s*/, '').trim();
    if (key && text) return { key, text };
  }
  return null;
}

/** A bracket right after a value that gives it again (a bare number) or the dice it comes from, closed or cut. */
const DERIVED_BRACKET = new RegExp(String.raw`^\(\s*(?:[+\-\u2212\u2013]?\d+\s*\)|${DICE}[^)]*\)?)`, 'iu');

/**
 * A rest that changes what the value means, rather than noting what it is made of: another value
 * beside it ("(12 in lair)", "7 abroad, 9 in lair"), a sum on it ("+ the spell's level"), or a
 * share of it ("(each)", "per level"). The value is then the whole text, kept as printed. Only the
 * rest's first part counts, after a bracket that gives the value again ("+2 (12)", "33 (6d8 + 6)").
 */
export function qualifies(rest: string): boolean {
  if (/^[+\-\u2212\u2013\u00d7*/]/u.test(rest)) return true;
  const part = (rest.split(';')[0] ?? '').replace(DERIVED_BRACKET, '');
  return /(?<![\p{L}\p{N}.])[+\-\u2212\u2013]?\d/u.test(part) || /\b(?:each|per|every)\b/iu.test(part);
}

function put(drafts: Drafts, from: Draft, key: FieldKey, value: FieldValue | undefined, text: string, sentence: string, misfit?: string): Draft {
  const draft: Draft = { key, value, text, sources: from.sources, origin: from.origin, agreed: false, factors: [{ sentence, effect: DOUBT }], ...(misfit ? { misfit } : {}) };
  drafts.put(draft);
  return draft;
}

/** Dice, then a number in brackets and nothing after it. */
const DICE_THEN_NUMBER = new RegExp(String.raw`^\s*(${DICE})\s*\(\s*(\d+)\s*\)\s*$`, 'iu');

/** Hit points printed as dice and the number they roll on average (rounded down): that number. */
function averaged(context: FillContext, drafts: Drafts, draft: Draft, field: TemplateField): boolean {
  const match = field.type === 'number' && field.meaning === 'hit-points' ? DICE_THEN_NUMBER.exec(draft.text) : null;
  const [dice, number] = [match?.[1]?.trim() ?? '', Number(match?.[2])];
  if (!match || diceAverage(dice) !== number) return false;
  drafts.replace({
    key: draft.key, value: number, text: draft.text, sources: draft.sources, origin: draft.origin, agreed: draft.agreed,
    factors: [...draft.factors, { sentence: `It is the number in brackets after ${dice}, the average they roll.`, effect: 1 }],
  });
  const into = context.parts.model.order.find((key) => key !== draft.key && !drafts.has(key) && nameScore('hit dice', context.parts.lexicon.get(key) ?? new Map()) >= SYNONYM);
  const read = into ? coerced(context.parts.model.fields.get(into), dice) : null;
  if (into && read && !read.misfit) {
    drafts.put({ key: into, value: read.value, text: dice, sources: draft.sources, origin: draft.origin, agreed: draft.agreed, factors: [{ sentence: `It is the dice printed before the hit points ${number}, which they roll on average.`, effect: 1 }] });
  }
  return true;
}

function settle(context: FillContext, drafts: Drafts, draft: Draft, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  const field = context.parts.model.fields.get(draft.key);
  if (!field || !TOKENS[field.type] || typeof draft.value !== 'string' || !valueMisfit(field, draft.value)) return;
  if (averaged(context, drafts, draft, field)) return;
  // A word or dash printed in the value's place ("special", "–") is kept as printed, flagged.
  const lead = typedLead(field, draft.text);
  if (!lead) return;
  const reader = context.parts.readers.get(draft.key);
  const bracket = openingBracket(lead.rest);
  const read = bracket ? reader?.read(`${lead.text} ${bracket}`) ?? null : null;
  const rest = read && bracket ? lead.rest.slice(bracket.length).replace(/^[\s;,.:]+/, '').trim() : lead.rest;
  const sibling = rest ? namedSibling(context, drafts, draft.key, rest) : null;
  if (!sibling && !lead.parted && qualifies(rest)) return;
  drafts.replace({
    key: draft.key, value: lead.value, text: lead.text, sources: draft.sources, origin: draft.origin, agreed: false,
    factors: [...draft.factors, { sentence: `It is the value at the start of "${draft.text}"; what follows is no part of it.`, effect: DOUBT }],
  });
  for (const [key, value] of Object.entries(read?.values ?? {})) {
    if (key !== draft.key && !drafts.has(key)) put(drafts, draft, key, value, read?.texts[key] ?? '', `It is in brackets after ${lead.text}, where the template's pattern "${reader?.pattern ?? ''}" puts it.`);
  }
  if (!sibling) {
    if (rest) unmapped([], rest);
    return;
  }
  const into = context.parts.model.fields.get(sibling.key);
  const value = coerced(into, sibling.text);
  settle(context, drafts, put(drafts, draft, sibling.key, value.value, sibling.text, `It follows the name of ${into?.label ?? sibling.key} inside the value of ${field.label}.`, value.misfit), unmapped);
}

/** Every typed field holding text: its value, the rest handed on (see the module comment). */
export function settleTypedValues(context: FillContext, drafts: Drafts, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  for (const draft of drafts.all()) settle(context, drafts, draft, unmapped);
}
