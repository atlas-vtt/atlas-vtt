import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import { normKey } from '../../detect/textNorm';
import type { TemplateModel } from '../model/templateModel';
import { MEANING_WORDS, synonymsOf } from './abbreviations';
import { OVERLAP, SYNONYM } from '../../rules/weights';

/**
 * The field lexicon (§6.5): every word that names a field, with how strongly. A field is named by
 * its label, key and former keys and by the labels and headings of the blocks that show it (1.0),
 * by the words of its meaning and the abbreviation table (0.95), and by its score slots.
 */

export const EXACT = 1;
export { SYNONYM };

export type FieldLexicon = ReadonlyMap<FieldKey, ReadonlyMap<string, number>>;

export function fieldLexicon(model: TemplateModel): FieldLexicon {
  const lexicon = new Map<FieldKey, Map<string, number>>();
  for (const key of model.order) {
    const field = model.fields.get(key);
    if (!field) continue;
    const words = new Map<string, number>();
    const add = (text: string, score: number): void => {
      const word = normKey(text);
      if (word && (words.get(word) ?? 0) < score) words.set(word, score);
    };
    add(field.label, EXACT);
    add(key.replace(/_/g, ' '), EXACT);
    for (const former of field.formerKeys ?? []) add(former.replace(/_/g, ' '), EXACT);
    for (const shown of model.shownIn.get(key) ?? []) {
      // A block's label names the field only where the block shows this field alone.
      if (shown.fields.length === 1 || shown.type === 'entries') for (const word of shown.words) add(word, EXACT);
    }
    for (const word of field.meaning ? MEANING_WORDS[field.meaning] : []) add(word, SYNONYM);
    for (const word of [...words.keys()]) for (const synonym of synonymsOf(word)) add(synonym, SYNONYM);
    lexicon.set(key, words);
  }
  return lexicon;
}

/** How well a book label names a field: exact or synonym from the lexicon, else word overlap. */
export function nameScore(label: string, words: ReadonlyMap<string, number>): number {
  const key = normKey(label);
  const direct = words.get(key);
  if (direct !== undefined) return direct;
  const parts = new Set(key.split(' '));
  let best = 0;
  for (const word of words.keys()) {
    const other = new Set(word.split(' '));
    let shared = 0;
    for (const part of parts) if (other.has(part)) shared++;
    const jaccard = shared / (parts.size + other.size - shared);
    best = Math.max(best, OVERLAP * jaccard);
  }
  return best;
}

/**
 * How well a label names one entry of a list field: the share of its words found in one of the
 * field's names. A book often heads each entry with a shortened form of the list's name
 * ("Special" for "Special Abilities"), which word overlap halves.
 */
export function entryLabelScore(label: string, words: ReadonlyMap<string, number>): number {
  const parts = normKey(label).split(' ').filter(Boolean);
  if (!parts.length) return 0;
  let best = 0;
  for (const word of words.keys()) {
    const other = new Set(word.split(' '));
    best = Math.max(best, OVERLAP * (parts.filter((part) => other.has(part)).length / parts.length));
  }
  return Math.max(best, nameScore(label, words));
}
