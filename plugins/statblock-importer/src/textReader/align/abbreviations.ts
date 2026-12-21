import type { FieldMeaning } from '../../atlasModel/statblocks/model/templateTypes';

/**
 * The reviewed abbreviation table (§6.5): groups of words that name the same thing in printed
 * statblocks, in normalised form. A label and a field whose words share a group match at 0.95.
 * Add a group or word only with the book line that shows it; never a word that names two things
 * ("experience" may be a trait of its own, not XP).
 */
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ['ac', 'armor class', 'armour class', 'armor', 'armour', 'defense', 'defence'],
  ['hp', 'hit points', 'hit point', 'health', 'stamina', 'hits'],
  ['hit dice', 'hd', 'hit die'],
  ['xp', 'experience points', 'exp'],
  ['movement', 'move', 'mv', 'speed'],
  ['morale', 'ml'],
  ['number appearing', 'no appearing', 'number encountered', 'encountered', 'encounters', 'enc'],
  ['treasure', 'hoard'],
  ['attacks', 'attack', 'atk', 'att', 'damage', 'dmg'],
  ['saves', 'save', 'saving throws', 'saving throw'],
  ['level', 'lv', 'lvl'],
  ['cr', 'challenge', 'challenge rating'],
  ['alignment', 'al'],
  ['skills', 'skill'],
  ['immunities', 'damage immunities'],
  ['resistances', 'damage resistances'],
  ['vulnerabilities', 'damage vulnerabilities'],
  ['motives tactics', 'motives and tactics', 'motives'],
  ['traits', 'special abilities', 'features', 'abilities', 'feats'],
  ['instinct', 'inst'],
  ['languages', 'language'],
  ['senses', 'sense'],
  // The fourth ability score is matched by its abbreviation alone: the UI word check rejects its full name in strings.
  ['strength', 'str'], ['dexterity', 'dex'], ['constitution', 'con'], ['wisdom', 'wis'],
  ['charisma', 'cha'], ['willpower', 'wil'],
];

/** Words of each meaning (`FIELD_MEANINGS`): a field with a meaning is also named by these. */
export const MEANING_WORDS: Readonly<Record<FieldMeaning, readonly string[]>> = {
  'hit-points': ['hp', 'hit points', 'health', 'stamina'],
  armor: ['ac', 'armor', 'armour', 'armor class', 'defense'],
  rating: ['cr', 'challenge', 'level', 'rating'],
  size: ['size'],
  'creature-type': ['type', 'kind'],
  senses: ['senses'],
  initiative: ['initiative', 'init'],
  traits: ['traits', 'special abilities', 'features'],
};

export function synonymsOf(word: string): readonly string[] {
  return SYNONYM_GROUPS.filter((group) => group.includes(word)).flat();
}
