/**
 * Words that name what a statblock is made of (§6.3 "statblock or not", spikes-reading §2 rule 8),
 * in normalised form. A reviewed table, not a learned one: add a word only with the corpus line
 * that shows it.
 */

export const HIT_POINT_WORDS: ReadonlySet<string> = new Set(['hp', 'hit points', 'hit point', 'hit dice', 'hd', 'stamina', 'health', 'hits', 'hit die', 'thresholds']);

export const ARMOUR_WORDS: ReadonlySet<string> = new Set(['ac', 'armor', 'armour', 'armor class', 'armour class', 'defense', 'defence', 'evasion', 'difficulty']);

export const RATING_WORDS: ReadonlySet<string> = new Set(['cr', 'challenge', 'level', 'lv', 'lvl', 'tier', 'rating', 'xp', 'hd']);

/** Every word that tells a stat line, for table headers and the sibling rule. */
export const MEANING_WORDS: ReadonlySet<string> = new Set([
  ...HIT_POINT_WORDS, ...ARMOUR_WORDS, ...RATING_WORDS,
  'stress', 'str', 'dex', 'wil', 'morale', 'ml', 'speed', 'move', 'mv', 'atk', 'attacks', 'attack', 'saves', 'save', 'size',
  'experience points', 'skill', 'inst', 'shock', 'dmg',
]);

const NONE: ReadonlySet<string> = new Set();

/**
 * Whether any label is a word of `set`. A label in `shared` (one a kind's records share) is also
 * read by its first word: a book qualifies the word it means after it ("Hits Total", "Defense
 * Class"), and a label most records of a kind print is a field, never a word of one record's text.
 */
export function hasAny(labels: Iterable<string>, set: ReadonlySet<string>, shared: ReadonlySet<string> = NONE): boolean {
  for (const label of labels) if (set.has(label) || (shared.has(label) && set.has(label.split(' ')[0] ?? ''))) return true;
  return false;
}
