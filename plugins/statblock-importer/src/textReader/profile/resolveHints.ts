import type { FieldKey, FieldType } from '../../atlasModel/statblocks/model/templateTypes';
import { nameScore, SYNONYM } from '../align/fieldLexicon';
import type { TemplateParts } from '../align/variantContext';
import { NUMBERED } from '../../profiles/fieldHints';
import type { FieldHint, ProfilePattern } from '../../profiles/profileTypes';

/**
 * Field hints (plan §5.6 "binds to any template"): a profile names the field a rule fills by the
 * field's label words, meaning and type in the template it was saved with. In the GM's template
 * a hint goes to the one field of that meaning, else to the field whose lexicon names its words
 * (as labels are aligned, §6.5), and only to a field of a kind that can hold the value. A hint that
 * finds no field leaves the reading's own rule in place.
 */

/** Kinds of field a value moves between: lists of entries, prose, score tables, and single values. */
function kindOf(type: FieldType): string {
  if (type === 'entries' || type === 'scores' || type === 'image' || type === 'spells') return type;
  if (type === 'markdown') return 'prose';
  return 'value';
}

function fits(hint: FieldType, field: FieldType): boolean {
  const a = kindOf(hint);
  const b = kindOf(field);
  // Prose may land in a text field, and one line of text in a markdown field.
  return a === b || (a === 'prose' && field === 'text') || (b === 'prose' && hint === 'text');
}

/** The field of the GM's template the hint names, or null. */
export function resolveHint(hint: FieldHint, parts: TemplateParts): FieldKey | null {
  const fields = parts.model.order.filter((key) => {
    const field = parts.model.fields.get(key);
    return field !== undefined && key !== 'name' && fits(hint.type, field.type);
  });
  if (hint.meaning) {
    const meant = fields.filter((key) => parts.model.fields.get(key)?.meaning === hint.meaning);
    if (meant.length === 1) return meant[0] ?? null;
  }
  let best: FieldKey | null = null;
  let bestScore = 0;
  for (const key of fields) {
    const score = nameScore(hint.label, parts.lexicon.get(key) ?? new Map());
    if (score > bestScore) [best, bestScore] = [key, score];
  }
  return bestScore >= SYNONYM ? best : null;
}

/** The pattern with each number replaced by the GM's field, or null when a hint finds no field. */
export function decodePattern(pattern: ProfilePattern, parts: TemplateParts): { readonly pattern: string; readonly fields: readonly FieldKey[] } | null {
  const keys = pattern.fields.map((hint) => resolveHint(hint, parts));
  if (keys.some((key) => key === null) || new Set(keys).size !== keys.length) return null;
  let missing = false;
  const decoded = pattern.pattern.replace(NUMBERED, (_match, index: string) => {
    const key = keys[Number(index)];
    if (!key) missing = true;
    return `{${key ?? ''}`;
  });
  return missing ? null : { pattern: decoded, fields: keys.filter((key): key is FieldKey => key !== null) };
}
