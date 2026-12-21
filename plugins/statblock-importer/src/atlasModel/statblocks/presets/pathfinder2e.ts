// SPDX-License-Identifier: AGPL-3.0-only AND LicenseRef-ORC-License

/**
 * The creature and the hazard of Pathfinder Second Edition (Remaster), laid
 * out in the order Monster Core and GM Core print them. Keys are the plain
 * ones a book reader fills (`perception`, `fort`, `strikes`). Perception is
 * what the creature rolls for initiative and Stealth what a complex hazard
 * rolls, so each carries the initiative meaning; a simple hazard's Stealth is
 * a DC, which reads as no modifier. Rarity and size are kept apart from the
 * other traits so filters and the token size read them.
 */

import type { BuiltInTemplate, EntryShape, TemplateField } from '../model/templateTypes';
import { PATHFINDER_2E_SOURCE } from './attributions';
import { builtIn, headerRow, nameField, portraitField, runInStat, sizeField } from './presetParts';

type EntryExtra = NonNullable<EntryShape['extras']>[number];

/** The action cost as the book prints it: ◆, ◆◆, ◆◆◆, ◇ (free) or ↺ (reaction). */
const ACTION_COST: EntryExtra = { key: 'cost', label: 'Actions', type: 'text' };
const ENTRY_TRAITS: EntryExtra = { key: 'traits', label: 'Traits', type: 'list' };

function rarityField(): TemplateField {
  return { key: 'rarity', label: 'Rarity', type: 'choice', options: ['Common', 'Uncommon', 'Rare', 'Unique'] };
}

function traitsField(): TemplateField {
  return { key: 'traits', label: 'Traits', type: 'list', meaning: 'traits' };
}

function descriptionField(): TemplateField {
  return { key: 'description', label: 'Description', type: 'markdown' };
}

function defenceFields(): TemplateField[] {
  return [
    { key: 'ac', label: 'AC', type: 'number', meaning: 'armor' },
    { key: 'fort', label: 'Fort', type: 'number' },
    { key: 'ref', label: 'Ref', type: 'number' },
    { key: 'will', label: 'Will', type: 'number' },
  ];
}

function damageFields(): TemplateField[] {
  return [
    { key: 'immunities', label: 'Immunities', type: 'text' },
    { key: 'weaknesses', label: 'Weaknesses', type: 'text' },
    { key: 'resistances', label: 'Resistances', type: 'text' },
  ];
}

export const PATHFINDER_2E_CREATURE: BuiltInTemplate = builtIn('builtin:pf2e-creature', 'Pathfinder 2e creature', 1, {
  source: PATHFINDER_2E_SOURCE,
  fields: [
    nameField(),
    portraitField(),
    { key: 'level', label: 'Level', type: 'rating', meaning: 'rating' },
    rarityField(),
    sizeField(),
    traitsField(),
    { key: 'perception', label: 'Perception', type: 'number', meaning: 'initiative' },
    { key: 'senses', label: 'Senses', type: 'text', meaning: 'senses' },
    { key: 'languages', label: 'Languages', type: 'text' },
    { key: 'skills', label: 'Skills', type: 'text' },
    { key: 'attributes', label: 'Attribute Modifiers', type: 'scores', slots: ['Str', 'Dex', 'Con', 'Int', 'Wis', 'Cha'] },
    { key: 'items', label: 'Items', type: 'text' },
    { key: 'interaction_abilities', label: 'Interaction Abilities', type: 'entries', prompt: 'Add an ability' },
    ...defenceFields(),
    { key: 'save_notes', label: 'Save Notes', type: 'text' },
    { key: 'hp', label: 'HP', type: 'number', meaning: 'hit-points' },
    { key: 'hardness', label: 'Hardness', type: 'number' },
    ...damageFields(),
    {
      key: 'defensive_abilities', label: 'Automatic and Reactive Abilities', type: 'entries', prompt: 'Add an ability',
      entry: { extras: [ACTION_COST, ENTRY_TRAITS] },
    },
    { key: 'speed', label: 'Speed', type: 'text' },
    {
      key: 'strikes', label: 'Strikes', type: 'entries', prompt: 'Add a Strike',
      entry: {
        extras: [
          { key: 'type', label: 'Type', type: 'text' },
          ACTION_COST,
          { key: 'bonus', label: 'Attack', type: 'text' },
          ENTRY_TRAITS,
          { key: 'damage', label: 'Damage', type: 'text' },
        ],
      },
    },
    {
      key: 'spellcasting', label: 'Spellcasting', type: 'entries', prompt: 'Add spells',
      entry: { extras: [{ key: 'dc', label: 'DC', type: 'number' }, { key: 'attack', label: 'Attack', type: 'text' }] },
    },
    {
      key: 'offensive_abilities', label: 'Offensive Abilities', type: 'entries', prompt: 'Add an ability',
      entry: { extras: [ACTION_COST, ENTRY_TRAITS] },
    },
    descriptionField(),
  ],
  layout: {
    maxColumns: 2,
    columnWidth: 22,
    blocks: [
      headerRow({ row: 'pchead00', section: 'pcname00', image: 'pcimage0' }, [
        { id: 'pctitle0', type: 'title', field: 'name', level: 1 },
        { id: 'pclevel0', type: 'line', fields: ['level'], pattern: 'Level {level}' },
        { id: 'pcrarity', type: 'line', fields: ['rarity', 'size'], pattern: '[{rarity} ][{size}]' },
        { id: 'pctags00', type: 'tags', field: 'traits', look: 'chips' },
      ]),
      { id: 'pcdesc00', type: 'text', field: 'description' },
      { id: 'pcperce0', type: 'stat', field: 'perception', look: 'run-in', pattern: '{perception|signed}[; {senses}]' },
      runInStat('pclangs0', 'languages'),
      runInStat('pcskill0', 'skills'),
      { id: 'pcattr00', type: 'scores', field: 'attributes', orientation: 'row', display: 'signed' },
      runInStat('pcitems0', 'items'),
      { id: 'pcinter0', type: 'entries', field: 'interaction_abilities' },
      { id: 'pcdivid0', type: 'divider' },
      {
        id: 'pcdefen0', type: 'row', align: 'start', blocks: [
          runInStat('pcac0000', 'ac'),
          { id: 'pcfort00', type: 'stat', field: 'fort', look: 'run-in', display: 'signed' },
          { id: 'pcref000', type: 'stat', field: 'ref', look: 'run-in', display: 'signed' },
          { id: 'pcwill00', type: 'stat', field: 'will', look: 'run-in', pattern: '{will|signed}[; {save_notes}]' },
        ],
      },
      { id: 'pchprow0', type: 'row', align: 'start', blocks: [runInStat('pchp0000', 'hp'), runInStat('pchardne', 'hardness')] },
      runInStat('pcimmune', 'immunities'),
      runInStat('pcweakne', 'weaknesses'),
      runInStat('pcresist', 'resistances'),
      { id: 'pcdefab0', type: 'entries', field: 'defensive_abilities' },
      { id: 'pcdivid1', type: 'divider' },
      runInStat('pcspeed0', 'speed'),
      { id: 'pcstrike', type: 'entries', field: 'strikes', addLabel: 'Add Strike' },
      { id: 'pcspells', type: 'entries', field: 'spellcasting', addLabel: 'Add spells' },
      { id: 'pcoffens', type: 'entries', field: 'offensive_abilities', addLabel: 'Add ability' },
    ],
  },
  sample: { name: 'Creature name', attributes: [3, 2, 2, 0, 1, -1] },
});

export const PATHFINDER_2E_HAZARD: BuiltInTemplate = builtIn('builtin:pf2e-hazard', 'Pathfinder 2e hazard', 1, {
  source: PATHFINDER_2E_SOURCE,
  fields: [
    nameField(),
    portraitField(),
    { key: 'level', label: 'Level', type: 'rating', meaning: 'rating' },
    rarityField(),
    traitsField(),
    { key: 'stealth', label: 'Stealth', type: 'text', meaning: 'initiative' },
    descriptionField(),
    { key: 'disable', label: 'Disable', type: 'text' },
    ...defenceFields(),
    { key: 'hardness', label: 'Hardness', type: 'number' },
    { key: 'hp', label: 'HP', type: 'number', meaning: 'hit-points' },
    { key: 'bt', label: 'BT', type: 'number' },
    ...damageFields(),
    {
      key: 'actions', label: 'Actions', type: 'entries', prompt: 'Add a reaction or action',
      entry: {
        extras: [ACTION_COST, ENTRY_TRAITS, { key: 'trigger', label: 'Trigger', type: 'text' }, { key: 'effect', label: 'Effect', type: 'text' }],
      },
    },
    { key: 'routine', label: 'Routine', type: 'text' },
    { key: 'reset', label: 'Reset', type: 'text' },
  ],
  layout: {
    maxColumns: 2,
    columnWidth: 22,
    blocks: [
      headerRow({ row: 'phhead00', section: 'phname00', image: 'phimage0' }, [
        { id: 'phtitle0', type: 'title', field: 'name', level: 1 },
        { id: 'phlevel0', type: 'line', fields: ['level'], pattern: 'Level {level}' },
        { id: 'phrarity', type: 'line', fields: ['rarity'] },
        { id: 'phtags00', type: 'tags', field: 'traits', look: 'chips' },
      ]),
      runInStat('phstealt', 'stealth'),
      { id: 'phdesc00', type: 'text', field: 'description' },
      runInStat('phdisabl', 'disable'),
      { id: 'phdivid0', type: 'divider' },
      {
        id: 'phdefen0', type: 'row', align: 'start', blocks: [
          runInStat('phac0000', 'ac'),
          { id: 'phfort00', type: 'stat', field: 'fort', look: 'run-in', display: 'signed' },
          { id: 'phref000', type: 'stat', field: 'ref', look: 'run-in', display: 'signed' },
          { id: 'phwill00', type: 'stat', field: 'will', look: 'run-in', display: 'signed' },
        ],
      },
      {
        id: 'phhardn0', type: 'row', align: 'start',
        blocks: [runInStat('phhardne', 'hardness'), runInStat('phhp0000', 'hp'), runInStat('phbt0000', 'bt')],
      },
      runInStat('phimmune', 'immunities'),
      runInStat('phweakne', 'weaknesses'),
      runInStat('phresist', 'resistances'),
      { id: 'phaction', type: 'entries', field: 'actions', addLabel: 'Add action' },
      runInStat('phrouti0', 'routine'),
      runInStat('phreset0', 'reset'),
    ],
  },
  sample: { name: 'Hazard name' },
});
