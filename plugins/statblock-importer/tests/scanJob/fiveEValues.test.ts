import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isExpressionError } from '../../src/atlasModel/statblocks/expressions/errors';
import { evaluateFormula } from '../../src/atlasModel/statblocks/expressions/evaluate';
import { parseFormula } from '../../src/atlasModel/statblocks/expressions/parse';
import type { FieldValue, StatblockTemplate } from '../../src/atlasModel/statblocks/model/templateTypes';
import { flattenReadingOrder } from '../../src/atlasModel/statblocks/model/treeQueries';
import { isEmptyValue } from '../../src/atlasModel/statblocks/values/emptyValue';
import { readerFor } from '../../src/atlasModel/statblocks/values/fieldValues';
import { numericValue } from '../../src/atlasModel/statblocks/values/numberText';
import { pairValue } from '../../src/atlasModel/statblocks/values/pairValues';
import { readStatblock } from '../../src/scan/fiveE/readStatblock';
import { FIVE_E_TEMPLATE_ID, fiveEValues } from '../../src/scanJob/fiveEValues';
import { noteProperties } from '../../src/scanJob/noteText';
import { templateFor } from '../../src/scanJob/scanCreate';
import { keyCounts, rankTemplates } from '../../src/scanJob/templateFit';
import { templatesFrom } from '../../src/atlas/vaultTemplates';
import { scanBoxOf, type CachedBox } from '../scan/scanLabFormat';
import { statblock } from './scanFixtures';

/**
 * Statblocks read in the 5E 2024 layout hold to Atlas's own SRD 5.2.1 statblocks: the same template,
 * the same value shapes, and the same modifier and save under every score. The boxes are the scan
 * fixtures (`tests/scan/fixtures/README.md`), the truth what Atlas's SRD statblocks of the same
 * creatures hold and the SRD prints; both are the SRD 5.2.1's, CC BY 4.0.
 */

interface FixtureBox {
  readonly id: string;
  readonly box: CachedBox;
  readonly pageWords: readonly (readonly [string, number])[];
  readonly bookWords: readonly (readonly [string, number])[];
}

const BOXES = JSON.parse(readFileSync(path.join(__dirname, '../scan/fixtures/scanBoxes.json'), 'utf8')) as FixtureBox[];

function readBox(id: string): ReturnType<typeof readStatblock> {
  const found = BOXES.find((box) => box.id === id);
  if (!found) throw new Error(`no fixture ${id}`);
  return readStatblock(scanBoxOf(found.box).parts, { pageWords: new Map(found.pageWords), bookWords: new Map(found.bookWords) });
}

interface Truth {
  /** What Atlas's SRD statblock of the creature holds under these keys. */
  readonly values: Readonly<Record<string, FieldValue>>;
  /** The modifier and save the SRD prints beside each score, Strength to Charisma. */
  readonly mod: readonly number[];
  readonly save: readonly number[];
}

const TRUTH: Readonly<Record<string, Truth>> = {
  'adult-red-dragon': {
    values: {
      ac: 19, initiative: 12, hp: 256, hit_dice: '19d12 + 133', cr: '17', stats: [27, 10, 25, 16, 13, 23],
      saves: { strength: 8, dexterity: 6, constitution: 7, intelligence: 3, wisdom: 7, charisma: 6 }, skillsaves: { Perception: 13, Stealth: 6 },
    },
    mod: [8, 0, 7, 3, 1, 6],
    save: [8, 6, 7, 3, 7, 6],
  },
  berserker: {
    values: {
      ac: 13, initiative: 1, hp: 67, hit_dice: '9d8 + 27', cr: '2', stats: [16, 12, 17, 9, 11, 9],
      saves: { strength: 3, dexterity: 1, constitution: 3, intelligence: -1, wisdom: 0, charisma: -1 },
    },
    mod: [3, 1, 3, -1, 0, -1],
    save: [3, 1, 3, -1, 0, -1],
  },
  'water-elemental': {
    values: {
      ac: 14, initiative: 2, hp: 114, hit_dice: '12d10 + 48', cr: '5', stats: [18, 14, 18, 5, 10, 8],
      saves: { strength: 4, dexterity: 2, constitution: 4, intelligence: -3, wisdom: 0, charisma: -1 },
    },
    mod: [4, 2, 4, -3, 0, -1],
    save: [4, 2, 4, -3, 0, -1],
  },
};

/**
 * What the template's ability table shows under each score, column by column, as Atlas works a
 * worked-out row out: the column's own field where it holds the score's pair, else its formula
 * over the score.
 */
function workedOut(template: StatblockTemplate, values: Readonly<Record<string, FieldValue>>): Record<string, (number | null)[]> {
  const block = flattenReadingOrder(template.layout.blocks).find((each) => each.type === 'scores' && each.field === 'stats');
  const field = template.fields.find((each) => each.key === 'stats');
  if (!block || block.type !== 'scores' || !field?.slots) return {};
  const reader = readerFor(values, template.fields);
  const scores = Array.isArray(values.stats) ? values.stats : [];
  return Object.fromEntries((block.columns ?? []).map((column) => [column.label ?? '', field.slots?.map((slot, index) => {
    const pair = column.field ? pairValue(values[column.field], field.slotKeys?.[index], slot) : undefined;
    if (pair !== undefined && !isEmptyValue(pair)) return numericValue(pair);
    const formula = column.formula ? parseFormula(column.formula) : null;
    const result = formula && !isExpressionError(formula) ? evaluateFormula(formula, reader, { value: scores[index] ?? null }) : null;
    return result?.ok ? result.value : null;
  }) ?? []]));
}

/** A template made for another book before made templates drew the ability table: every key, the scores in a plain row. */
function otherBook(): string {
  const builtIn = templatesFrom([]).find((template) => template.id === FIVE_E_TEMPLATE_ID);
  if (!builtIn) throw new Error('no built-in 5E template');
  const blocks = builtIn.template.layout.blocks.map((block) => (block.type === 'scores' ? { id: 'f5dcwje0', type: 'scores', field: 'stats', orientation: 'row' } : block));
  return JSON.stringify({ ...builtIn.raw, id: 'other-book-5q0fqc', layout: { ...builtIn.template.layout, blocks } });
}

describe('a statblock read in the 5E 2024 layout', () => {
  const ids = Object.keys(TRUTH);
  const statblocks = ids.map((id, index) => statblock(index, fiveEValues(readBox(id).fields)));
  const templates = templatesFrom([{ path: 'atlas-vtt/statblock-templates/Other book.atlastemplate', name: 'Other book', text: otherBook() }]);
  const fits = rankTemplates(keyCounts(statblocks), templates, FIVE_E_TEMPLATE_ID);
  const chosen = templateFor({ statblocks, templates, fits, templateId: fits[0]?.templateId ?? null, mode: 'with', fileName: 'Bestiary.pdf', unnamed: 'Unnamed' });

  it('is written on the built-in 5E template, over a template of the vault that holds as much', () => {
    expect(chosen).toMatchObject({ made: false, template: { id: FIVE_E_TEMPLATE_ID, builtIn: true } });
  });

  it.each(ids)('%s holds what Atlas\'s SRD statblock holds, in the same shapes', (id) => {
    const index = ids.indexOf(id);
    const note = noteProperties(statblocks[index]?.fields ?? {}, id, chosen.template.id);
    const truth = TRUTH[id]?.values ?? {};
    expect(Object.fromEntries(Object.keys(truth).map((key) => [key, note[key]]))).toEqual(truth);
    expect(note['atlas-template']).toBe(FIVE_E_TEMPLATE_ID);
    // every value has its field in the template
    const keys = new Set(chosen.template.template.fields.map((field) => field.key));
    expect(Object.keys(note).filter((key) => !keys.has(key) && key !== 'statblock' && key !== 'atlas-template')).toEqual([]);
  });

  it.each(ids)('%s shows the modifier and save the SRD prints beside every score', (id) => {
    const index = ids.indexOf(id);
    const shown = workedOut(chosen.template.template, statblocks[index]?.fields ?? {});
    expect(shown).toEqual({ Mod: TRUTH[id]?.mod, Save: TRUTH[id]?.save });
  });
});

describe('the values of a statblock read in the 5E 2024 layout', () => {
  it('hold every ability\'s save under its key, the skills under their names, and dice with a plain minus', () => {
    const values = fiveEValues({
      name: 'Spy', hit_dice: '6d8 − 6', stats: [10, 15, 10, 12, 14, 16], saves: [{ dexterity: 4 }],
      skillsaves: [{ deception: 5 }, { sleight_of_hand: 4 }, { animal_handling: 2 }], cr: '1',
    });
    expect(values).toEqual({
      name: 'Spy', hit_dice: '6d8 - 6', stats: [10, 15, 10, 12, 14, 16],
      saves: { strength: 0, dexterity: 4, constitution: 0, intelligence: 1, wisdom: 2, charisma: 3 },
      skillsaves: { Deception: 5, 'Sleight of Hand': 4, 'Animal Handling': 2 }, cr: '1',
    });
  });

  it('keep skills read as printed text, which fits no field, as printed: the value card shows them to fix', () => {
    expect(fiveEValues({ name: 'Bog Imp', skillsaves: 'Stealth +6 Gear Reed Spear' }).skillsaves).toBe('Stealth +6 Gear Reed Spear');
  });

  it('keep the saves as printed where no score was read', () => {
    expect(fiveEValues({ name: 'Wisp', saves: [{ dexterity: 4 }, { wisdom: 2 }] }).saves).toEqual({ dexterity: 4, wisdom: 2 });
  });

  it('give no save to a score that was not read', () => {
    expect(fiveEValues({ stats: [10, null, 10, 10, 10, 10] }).saves).toEqual({ strength: 0, constitution: 0, intelligence: 0, wisdom: 0, charisma: 0 });
    expect(fiveEValues({ name: 'Nothing read' })).toEqual({ name: 'Nothing read' });
  });
});
