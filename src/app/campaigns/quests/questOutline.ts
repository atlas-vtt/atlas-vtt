/** A quest where a list of quests shows it: how deep it stands under those it is part of, and the one right above it. */
export interface OutlineEntry<T> {
  readonly quest: T;
  readonly depth: number;
  readonly parent: T | undefined;
}

/**
 * Quests as they are listed, in their order: each followed by the ones that are part of it. `parentOf`
 * names the quest one is part of here, or none for one that stands by itself; so does one of a ring of
 * parents that leads back to it.
 */
export function questOutline<T>(quests: readonly T[], parentOf: (quest: T) => T | undefined): OutlineEntry<T>[] {
  const ends = (quest: T): boolean => {
    const seen = new Set<T>();
    let at: T | undefined = quest;
    while (at !== undefined && !seen.has(at)) {
      seen.add(at);
      at = parentOf(at);
    }
    return at === undefined;
  };
  const parts = new Map<T | undefined, T[]>();
  for (const quest of quests) {
    const parent = ends(quest) ? parentOf(quest) : undefined;
    parts.set(parent, [...(parts.get(parent) ?? []), quest]);
  }
  const listed = (parent: T | undefined, depth: number): OutlineEntry<T>[] =>
    (parts.get(parent) ?? []).flatMap((quest) => [{ quest, depth, parent }, ...listed(quest, depth + 1)]);
  return listed(undefined, 0);
}
