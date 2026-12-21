import type { FieldKey } from '../../atlasModel/statblocks/model/templateTypes';
import type { RecordReading } from '../align/readingTypes';
import { normKey } from '../../detect/textNorm';
import type { VariantMapping } from '../model/bookMapping';
import type { PatternReader } from '../align/patternReader';

/**
 * The words a book lists under each field of a joined pattern ("Immunities Poison; Charmed"), read
 * from the records where both parts are printed. A record printing one part only ("Immunities
 * Frightened") is then told by its words: every one of them listed under the same field elsewhere.
 */

export type JoinWords = ReadonlyMap<FieldKey, ReadonlySet<string>>;

export function itemsOf(text: string): string[] {
  return text.split(/[,;]/).map((item) => normKey(item.replace(/\([^)]*\)/g, ''))).filter(Boolean);
}

export function joinWords(readings: readonly RecordReading[], variant: VariantMapping, reader: (pattern: string) => PatternReader | null): JoinWords {
  const words = new Map<FieldKey, Set<string>>();
  for (const rule of variant.labels) {
    if (!rule.reader?.includes('|join:')) continue;
    const pattern = reader(rule.reader);
    for (const reading of readings) {
      for (const pair of reading.pairs) {
        if (pair.label !== rule.label) continue;
        const read = pattern?.read(pair.value);
        if (!read || read.ambiguous) continue;
        for (const [key, text] of Object.entries(read.texts)) {
          const set = words.get(key) ?? new Set<string>();
          for (const item of itemsOf(text)) set.add(item);
          words.set(key, set);
        }
      }
    }
  }
  return words;
}

/** The field every item of a lone part is listed under, and no other field of the pattern. */
export function joinFieldOf(text: string, keys: readonly FieldKey[], words: JoinWords): FieldKey | null {
  const items = itemsOf(text);
  if (!items.length) return null;
  const fits = keys.filter((key) => items.every((item) => words.get(key)?.has(item)));
  return fits.length === 1 ? fits[0] ?? null : null;
}
