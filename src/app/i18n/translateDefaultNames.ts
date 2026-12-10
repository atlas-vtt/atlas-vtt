import { ownText, type MessageKey } from '.';

interface NamedEntry {
  name: string;
}

export interface DefaultNameTranslation<T> {
  entries: T[];
  found: number;
  translated: number;
}

/** Translates matching shipped names once, preserving IDs, custom names and all other fields. */
export function translateDefaultNames<T extends NamedEntry>(
  entries: readonly T[],
  sourceOf: (entry: T) => { name: string; key?: MessageKey } | undefined,
): DefaultNameTranslation<T> {
  let found = 0;
  let translated = 0;
  const updated = entries.map((entry) => {
    const source = sourceOf(entry);
    if (!source) return entry;
    found++;
    if (entry.name !== source.name) return entry;
    const name = source.key && ownText(source.key);
    if (!name || name === entry.name) return entry;
    translated++;
    return { ...entry, name };
  });
  return { entries: updated, found, translated };
}
