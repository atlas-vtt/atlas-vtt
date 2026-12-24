import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';

/** An invented adversary template for the reading's tests, with the display patterns a GM would give it. */
export function adversaryTemplate(): StatblockTemplate {
  return {
    format: TEMPLATE_FORMAT,
    version: TEMPLATE_VERSION,
    id: 'test-adversary-a1b2c3',
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'tier', label: 'Tier', type: 'number' },
      { key: 'type', label: 'Type', type: 'text' },
      { key: 'description', label: 'Description', type: 'markdown' },
      { key: 'motives_and_tactics', label: 'Motives & Tactics', type: 'text' },
      { key: 'difficulty', label: 'Difficulty', type: 'number' },
      { key: 'thresholds', label: 'Thresholds', type: 'text' },
      { key: 'hp', label: 'HP', type: 'number', meaning: 'hit-points' },
      { key: 'stress', label: 'Stress', type: 'number' },
      { key: 'atk', label: 'ATK', type: 'text' },
      { key: 'attack', label: 'Attack', type: 'text' },
      { key: 'range', label: 'Range', type: 'text' },
      { key: 'damage', label: 'Damage', type: 'text' },
      { key: 'feats', label: 'Features', type: 'entries' },
    ],
    layout: {
      maxColumns: 1,
      blocks: [
        { id: 'title000', type: 'title', field: 'name', level: 1 },
        { id: 'tierline', type: 'line', fields: ['tier', 'type'], pattern: 'Tier {tier} {type}' },
        { id: 'lede0000', type: 'text', field: 'description' },
        { id: 'motives0', type: 'stat', field: 'motives_and_tactics', label: 'Motives & Tactics', look: 'run-in' },
        { id: 'diffic00', type: 'stat', field: 'difficulty', look: 'run-in' },
        { id: 'thresh00', type: 'stat', field: 'thresholds', look: 'run-in' },
        { id: 'hp000000', type: 'stat', field: 'hp', label: 'HP', look: 'run-in' },
        { id: 'stress00', type: 'stat', field: 'stress', look: 'run-in' },
        { id: 'atk00000', type: 'stat', field: 'atk', label: 'ATK', look: 'run-in' },
        { id: 'weapon00', type: 'line', fields: ['attack', 'range', 'damage'], pattern: '{attack}: {range} \\| {damage}' },
        { id: 'feats000', type: 'entries', field: 'feats', heading: 'Features' },
      ],
    },
  };
}

/** Three pages of invented adversaries, two a page. */
export const ADVERSARIES = [
  { name: 'Moss Lurker', tier: 1, kind: 'Skulk', stats: { difficulty: 12, hp: 4, stress: 3, weapon: 'Claws' }, features: [['Cling - Passive', 'It climbs walls as easily as it walks.'], ['Pounce - Action', 'Mark a Stress to leap on a target.']] },
  { name: 'Reed Witch', tier: 2, kind: 'Support', stats: { difficulty: 14, hp: 5, stress: 4, weapon: 'Staff' }, features: [['Hex - Action', 'A target within Far range loses its next reaction.']] },
  { name: 'Ash Hound', tier: 1, kind: 'Minion', stats: { difficulty: 10, hp: 1, stress: 1, weapon: 'Bite' }, features: [['Pack - Passive', 'It deals extra damage beside another hound.']] },
  { name: 'Salt Giant', tier: 3, kind: 'Bruiser', stats: { difficulty: 16, hp: 9, stress: 4, weapon: 'Fists' }, features: [['Quake - Action', 'Every target within Close range falls down.'], ['Slow - Passive', 'It acts once a round.']] },
  { name: 'Glass Moth', tier: 2, kind: 'Ranged', stats: { difficulty: 13, hp: 3, stress: 2, weapon: 'Dust' }, features: [['Shimmer - Passive', 'Attacks against it are made at disadvantage.']] },
  { name: 'Bog Warden', tier: 2, kind: 'Leader', stats: { difficulty: 15, hp: 7, stress: 5, weapon: 'Halberd' }, features: [['Rally - Action', 'Spend a Fear to spotlight two allies.']] },
] as const;
