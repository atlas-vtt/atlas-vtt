import { PERCENTILE_CHECK_DICE_SET_ID } from '../builtInDiceSets';
import type { SystemPreset } from '../../types/systemPresetTypes';
import { HP_RESOURCE } from '../../resources/resourceDefinitions';
import { builtInPresetId, conditionsOf } from './presetHelpers';

/**
 * Call of Cthulhu 7th Edition has no grid: firearm ranges, blast radii and
 * movement in a fight (MOV yards a round and still act, five times MOV for one
 * who only runs) are all in yards, so a square is one yard and the ruler
 * measures the exact distance. Conditions are the states on
 * the official character sheet (Major Wound, Dying, Unconscious, Temporary and
 * Indefinite Insanity) plus death, a bout of madness, Prone from a major wound
 * and Stunned from stun weapons.
 */
export const CALL_OF_CTHULHU: SystemPreset = {
  id: builtInPresetId('coc7e'),
  name: 'Call of Cthulhu',
  builtIn: true,
  rules: {
    gridDefaults: {
      unitType: 'yards',
      unitDistance: 1,
      measurementMode: 'metric',
      diagonalRule: 'euclidean',
      abstractRangeBands: [],
    },
    // A round's move is MOV yards with an action left, and five times MOV at a sprint. A human's MOV is 8.
    movement: {
      steps: [{ name: 'Move', multiple: 1, color: '#22c55e' }, { name: 'Sprint', multiple: 5, color: '#f59e0b' }],
      countPerTurn: true,
      speed: 8,
    },
    // Percentile skill rolls: the skill is the target, 01 is a critical success, 100 a fumble.
    dice: { defaultRoll: '1d100', crit: 'roll-under' },
    diceSetId: PERCENTILE_CHECK_DICE_SET_ID,
    conditions: conditionsOf('coc7e', [
      { name: 'Major Wound', color: '#dc2626', icon: 'bleeding-wound' },
      { name: 'Dying', color: '#7f1d1d', icon: 'heartbeat' },
      { name: 'Unconscious', color: '#1e3a8a', icon: 'sleepy' },
      { name: 'Dead', color: '#1f2937', icon: 'skull' },
      { name: 'Temporary Insanity', color: '#7c3aed', icon: 'brain-tentacle' },
      { name: 'Indefinite Insanity', color: '#4c1d95', icon: 'psychic-waves' },
      { name: 'Bout of Madness', color: '#c026d3', icon: 'screaming' },
      { name: 'Prone', color: '#d97706', icon: 'foot-trip' },
      { name: 'Stunned', color: '#fbbf24', icon: 'knocked-out-stars' },
    ]),
    resources: [{ ...HP_RESOURCE }],
    statblockRoles: [
      { id: 'creature', name: 'Creature', templateId: 'builtin:percentile-creature' },
      { id: 'character', name: 'Character', templateId: 'builtin:percentile-creature' },
    ],
  },
};
