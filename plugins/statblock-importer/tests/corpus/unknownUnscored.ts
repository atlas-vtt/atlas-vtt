/**
 * Keys a book's truth leaves unscored for the whole book, by book hash: the truth's makers wrote what
 * they did not score into the book-level notes beside the truths (`text-lab/unknown/notes/truth-{a,b,c}.md`,
 * prose), not into the truth files, so this table restates those sentences as template keys. Only a
 * sentence about every statblock of a book is here; one about a single statblock is that statblock's
 * own note in its truth (`UnknownStatblock.unscored`). A key listed here is never charged as read into
 * an empty field (`emptyKeys`): the truth cannot say whether a value read there is right.
 */
export const BOOK_UNSCORED: Readonly<Record<string, readonly string[]>> = {
  // truth-c: mounts, core system, manufacturer and role are not scored.
  '0e61dfbe': ['mounts', 'core_system', 'manufacturer', 'role'],
  // truth-b: the flavour prose before the name is not scored.
  '335170bf': ['description'],
  // truth-b: the description and the Treasure prose are not scored.
  '4b253202': ['description', 'treasure'],
  // truth-a: size and type are not scored.
  '61108017': ['size', 'type'],
  // truth-a: the modifiers-only ability row, the skill lines and the mixed vulnerable/resistant/immune lines are not scored.
  '68ec51a1': ['stats', 'skillsaves', 'damage_vulnerabilities', 'damage_resistances', 'damage_immunities', 'condition_immunities'],
  // truth-b: the description sentences are not scored.
  '7e1fd07f': ['description'],
  // truth-a: the modifiers-only stats, the challenge, size, type, alignment and the combined immunities line are not scored.
  '8ca8f25d': ['stats', 'cr', 'size', 'type', 'alignment', 'damage_immunities', 'condition_immunities'],
  // truth-a: saves are keyed only where the save differs from the modifier.
  bb762cf9: ['saves'],
  // truth-c: languages, spirit magic, rune spells, treasure, ransom and the free-text abilities are not scored.
  de618f1d: ['languages', 'spirit_magic', 'rune_spells', 'treasure', 'ransom', 'abilities'],
  // truth-c: Combat, Interaction, Use and Loot are not scored.
  df5730fd: ['combat', 'interaction', 'use', 'loot'],
  // truth-c: gear and cyberware are not scored.
  ef07cc38: ['gear', 'cyberware'],
};
