import { ownText, type MessageKey } from '.';

interface NamedEntry {
  id: string;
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
  defaults: ReadonlyMap<string, NamedEntry>,
  keyFor: (entry: NamedEntry) => MessageKey | undefined,
): DefaultNameTranslation<T> {
  let found = 0;
  let translated = 0;
  const updated = entries.map((entry) => {
    const source = defaults.get(entry.id);
    if (!source) return entry;
    found++;
    if (entry.name !== source.name) return entry;
    const key = keyFor(source);
    const name = key && ownText(key);
    if (!name || name === entry.name) return entry;
    translated++;
    return { ...entry, name };
  });
  return { entries: updated, found, translated };
}
