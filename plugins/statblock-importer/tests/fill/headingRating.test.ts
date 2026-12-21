import { describe, expect, it } from 'vitest';
import { FIVE_E_2014_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2014';
import type { StatblockTemplate, TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { headingRating, nameBracket } from '../../src/textReader/fill/headingRating';

const base = FIVE_E_2014_MONSTER.template;

function withFields(change: (fields: TemplateField[]) => TemplateField[]): StatblockTemplate {
  return { ...base, fields: change(base.fields) };
}

const challenge = templateParts(base);
const levelled = templateParts(withFields((fields) => fields.map((field) => (field.key === 'cr' ? { key: 'cr', label: 'Level', type: 'rating' } : field))));
const twoTiers = templateParts(withFields((fields) => [...fields, { key: 'rank', label: 'Rank', type: 'number', meaning: 'rating' }]));
const noTier = templateParts(withFields((fields) => fields.filter((field) => field.key !== 'cr')));

describe('a rating set beside the name', () => {
  it('reads a value after a label word of the field as that field, labelled', () => {
    expect(headingRating(challenge, 'CR 2')).toEqual({ key: 'cr', value: 2, text: '2', labelled: true });
    expect(headingRating(challenge, 'Challenge 1/8 (25 XP)')).toMatchObject({ key: 'cr', text: '1/8', labelled: true });
    expect(headingRating(levelled, 'Level 5')).toMatchObject({ key: 'cr', value: 5, labelled: true });
  });

  it('reads a value after another word, or a bare one, by its place where the template has one tier field', () => {
    expect(headingRating(levelled, 'CREATURE 3')).toEqual({ key: 'cr', value: 3, text: '3', labelled: false });
    expect(headingRating(levelled, 'HAZARD -1')).toMatchObject({ value: -1, labelled: false });
    expect(headingRating(levelled, 'CREATURE \u20131')).toMatchObject({ value: -1, text: '-1' });
    expect(headingRating(levelled, '4 (12)')).toMatchObject({ value: 4, text: '4', labelled: false });
  });

  it('takes the field its label names among several tier fields, and none by place alone', () => {
    expect(headingRating(twoTiers, 'Rank 3')).toMatchObject({ key: 'rank', value: 3, labelled: true });
    expect(headingRating(twoTiers, 'CR 3')).toMatchObject({ key: 'cr', labelled: true });
    expect(headingRating(twoTiers, '3')).toBeNull();
  });

  it('reads nothing that is more than a rating, or where no field holds a tier', () => {
    expect(headingRating(levelled, 'ORC WARCHIEF')).toBeNull();
    expect(headingRating(levelled, 'CREATURE 3 UNCOMMON EVIL')).toBeNull();
    expect(headingRating(levelled, 'Hill Giant Chief 7')).toBeNull();
    expect(headingRating(noTier, 'CR 2')).toBeNull();
  });
});

describe('a rating in brackets at the end of the name', () => {
  it('leaves the name when the bracket reads as the field with its label', () => {
    expect(nameBracket(challenge, 'Minion (CR 1/8)')).toEqual({ name: 'Minion', rating: { key: 'cr', value: '1/8', text: '1/8', labelled: true } });
  });

  it('stays in the name when it carries no label of the field, or no name is left', () => {
    expect(nameBracket(levelled, 'Skeleton Mook (5th)')).toBeNull();
    expect(nameBracket(levelled, 'Skeleton Mook (3)')).toBeNull();
    expect(nameBracket(challenge, 'Bandit (Captain)')).toBeNull();
    expect(nameBracket(challenge, '(CR 2)')).toBeNull();
    expect(nameBracket(noTier, 'Minion (CR 1/8)')).toBeNull();
  });
});
