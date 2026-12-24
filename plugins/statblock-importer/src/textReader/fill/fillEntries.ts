import type { FieldKey, FieldValue } from '../../atlasModel/statblocks/model/templateTypes';
import { EXACT, nameScore } from '../align/fieldLexicon';
import type { RecordReading } from '../align/readingTypes';
import { descriptionField } from '../align/variantContext';
import type { SpanId } from '../../pipeline/analysisTypes';
import type { Drafts, FillContext } from './drafts';
import { runsOn, splitWrongly } from '../align/valueShape';
import { DOUBT } from '../../rules/weights';

/**
 * Entries to entries fields (§6.5 "Entries"). Reading one is the entry's name in the book's entry
 * style; reading two is the field its section head names (or the only entries field before any
 * head). An entry named exactly like another field ("Critical Damage") fills that field. Free text
 * after the stat lines is the description where the GM showed so, or the only markdown field.
 */

interface Collected {
  items: FieldValue[];
  sources: SpanId[];
  styled: boolean;
  named: boolean;
  /** An entry's text holds another lead-in or a table row: two parts have run together. */
  joined: boolean;
}

export function entryValue(context: FillContext, key: FieldKey, name: string, desc: string): FieldValue {
  const shape = context.parts.model.fields.get(key)?.entry;
  return { [shape?.nameKey ?? 'name']: name, [shape?.textKey ?? 'desc']: desc };
}

function namedField(context: FillContext, name: string): FieldKey | null {
  for (const key of context.parts.model.order) {
    const field = context.parts.model.fields.get(key);
    // Only a field of plain text takes an entry's text ("Critical Damage"); a spell list keeps its entry.
    if (!field || (field.type !== 'text' && field.type !== 'markdown') || key === 'name') continue;
    if (nameScore(name, context.parts.lexicon.get(key) ?? new Map()) >= EXACT) return key;
  }
  return null;
}

export function fillEntries(context: FillContext, reading: RecordReading, drafts: Drafts, unmapped: (spans: readonly SpanId[], text: string) => void): void {
  const collected = new Map<FieldKey, Collected>();
  /** Entries lists one of whose entries went to a field the book also labels. */
  const lent = new Set<FieldKey>();
  const colons = reading.entries.filter((entry) => entry.stop === ':').length;
  const stop = colons * 2 > reading.entries.length ? ':' : '.';
  for (const entry of reading.entries) {
    const special = namedField(context, entry.name);
    if (special && !drafts.has(special)) {
      // Where the book also prints the name as a label, an entry of that name may be an ability of its own.
      const alsoLabel = context.variant.labels.some((rule) => rule.field === special);
      const list = context.variant.entries.find((candidate) => candidate.head === entry.head)?.field;
      if (alsoLabel && list) lent.add(list);
      drafts.put({
        key: special, value: entry.desc, text: entry.desc, sources: entry.spans, origin: 'entry', agreed: !alsoLabel,
        factors: [
          { sentence: `The entry "${entry.name}" is named like this field.`, effect: 1 },
          ...(alsoLabel ? [{ sentence: `Elsewhere this book prints "${entry.name}" as a label: here it stands among the abilities.`, effect: DOUBT }] : []),
        ],
      });
      continue;
    }
    const rule = context.variant.entries.find((candidate) => candidate.head === entry.head);
    if (!rule?.field) {
      unmapped(entry.spans, `${entry.name}. ${entry.desc}`);
      continue;
    }
    const into = collected.get(rule.field) ?? { items: [], sources: [], styled: true, joined: false, named: rule.source !== 'rules' || entry.head !== null || context.parts.model.entries.length === 1 };
    into.items.push(entryValue(context, rule.field, entry.name, entry.desc));
    into.sources.push(...entry.spans);
    if (context.variant.entryLook !== null && entry.nameLook !== context.variant.entryLook) into.styled = false;
    if (!entry.name || !entry.desc) into.styled = false;
    if (runsOn(entry.desc, stop)) into.joined = true;
    collected.set(rule.field, into);
  }
  for (const [key, into] of collected) {
    if (splitWrongly(reading.entries.filter((entry) => context.variant.entries.find((rule) => rule.head === entry.head)?.field === key))) into.joined = true;
    drafts.put({
      key, value: into.items, text: `${into.items.length} entries`, sources: into.sources, origin: 'entry', agreed: into.styled && into.named && !into.joined && !lent.has(key),
      factors: [
        ...(lent.has(key) ? [{ sentence: 'One of its entries went to a field of the same name; it may belong in this list.', effect: DOUBT }] : []),
        ...(into.joined ? [{ sentence: 'An entry\u2019s text holds what looks like another entry or a table row.', effect: DOUBT }] : []),
        into.styled ? { sentence: 'Every entry name is set in this book\u2019s entry style.', effect: 1 } : { sentence: 'Some entry names are set unlike the others.', effect: DOUBT },
        into.named ? { sentence: 'The section they sit in names this field.', effect: 1 } : { sentence: 'No heading says which list they belong to.', effect: DOUBT },
      ],
    });
  }
  const freeRule = context.variant.freeText;
  const description = freeRule?.field ?? descriptionField(context.parts);
  const free = reading.free;
  if (description && !drafts.has(description) && free.length) {
    const text = free.map((part) => part.text).join('\n\n');
    const alike = freeRule !== null && free.every((part) => part.bullet === freeRule.bullet);
    drafts.put({
      key: description, value: text, text, sources: free.flatMap((part) => part.spans), origin: 'slot', agreed: alike,
      factors: alike
        ? [{ sentence: freeRule.source === 'rules' ? 'It is the text after the stat lines, set as in this book\u2019s other statblocks.' : 'It is the text after the stat lines, set like the text you confirmed.', effect: 1 }]
        : [{ sentence: 'It is the text after the stat lines that no label or entry took.', effect: DOUBT }],
    });
  } else {
    for (const part of free) unmapped(part.spans, part.text);
  }
}
