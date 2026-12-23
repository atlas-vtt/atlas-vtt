import { describe, expect, it } from 'vitest';
import { FIVE_E_2014_MONSTER } from '../../src/atlasModel/statblocks/presets/fiveE2014';
import type { FieldValue, TemplateField } from '../../src/atlasModel/statblocks/model/templateTypes';
import { templateParts } from '../../src/textReader/align/variantContext';
import { Drafts, fillContext } from '../../src/textReader/fill/drafts';
import { openingBracket, qualifies, settleTypedValues, typedLead } from '../../src/textReader/fill/typedValues';
import type { VariantMapping } from '../../src/textReader/model/bookMapping';

const number: TemplateField = { key: 'ac', label: 'AC', type: 'number' };
const rating: TemplateField = { key: 'hd', label: 'HD', type: 'rating' };

const variant: VariantMapping = {
  id: 'v', shape: 'block', templateId: FIVE_E_2014_MONSTER.template.id, start: '', labels: [], slots: [], entries: [], rareLabels: [],
  descriptionLook: null, entryLook: null, restField: null, freeText: null, besideLabels: true, skipped: false,
};

function settledDrafts(texts: Record<string, string>, unmapped: string[] = []): Drafts {
  const context = fillContext(templateParts(FIVE_E_2014_MONSTER.template), variant, new Map());
  const drafts = new Drafts();
  for (const [key, text] of Object.entries(texts)) drafts.put({ key, value: text, text, sources: [], origin: 'label', agreed: true, factors: [], misfit: 'not a number' });
  settleTypedValues(context, drafts, (_spans, text) => unmapped.push(text));
  return drafts;
}

function settled(texts: Record<string, string>): { values: Record<string, FieldValue | undefined>; unmapped: string[] } {
  const unmapped: string[] = [];
  const drafts = settledDrafts(texts, unmapped);
  return { values: Object.fromEntries(drafts.all().map((draft) => [draft.key, draft.value])), unmapped };
}

describe('the value a typed field allows at the start of its text', () => {
  it('reads the value before a note and keeps the note as the rest', () => {
    expect(typedLead(number, '15 (natural armor)')).toEqual({ text: '15', value: 15, rest: '(natural armor)', parted: false });
    expect(typedLead(number, '+2 (12)')).toEqual({ text: '+2', value: 2, rest: '(12)', parted: false });
    expect(typedLead(number, '10; Weaknesses cold iron 2')).toMatchObject({ rest: 'Weaknesses cold iron 2', parted: true });
    expect(typedLead(rating, '3+1 (13 hp)')?.value).toBe('3+1');
  });

  it('reads nothing where the text opens with no value of the type, or the value took a bracket\'s start', () => {
    expect(typedLead(number, '1d4 hp')).toBeNull();
    expect(typedLead(number, 'special')).toBeNull();
    expect(typedLead(number, '136)')).toBeNull();
  });

  it('takes a bracketed part with its brackets matched', () => {
    expect(openingBracket('(7d8 + 21) Speed 30 ft.')).toBe('(7d8 + 21)');
    expect(openingBracket('(16 (with shield)) more')).toBe('(16 (with shield))');
    expect(openingBracket('(24d8 + Throw:')).toBeNull();
    expect(openingBracket('note')).toBeNull();
  });
});

describe('a rest that qualifies the value', () => {
  it('holds another value, a sum on it or a share of it', () => {
    expect(qualifies('(12 in lair)')).toBe(true);
    expect(qualifies('abroad, 9 in lair')).toBe(true);
    expect(qualifies('+ the spell\u2019s level')).toBe(true);
    expect(qualifies('(each)')).toBe(true);
  });

  it('is no note of what the value is made of', () => {
    expect(qualifies('(natural armor)')).toBe(false);
    expect(qualifies('(chain shirt, shield)')).toBe(false);
    expect(qualifies('No armor Poisoned knife d4')).toBe(false);
  });

  it('looks past a bracket that gives the value again, and stops at the next part', () => {
    expect(qualifies('(12)')).toBe(false);
    expect(qualifies('(19) Bite (Bat Form Only).')).toBe(false);
    expect(qualifies('(6d8 + Speed 20 ft., Climb 20 ft.')).toBe(false);
    expect(qualifies('(natural armor); Speed 30 ft.')).toBe(false);
  });
});

describe('settling typed fields that hold text', () => {
  it('keeps the number and sets a note no field takes aside', () => {
    expect(settled({ ac: '15 (natural armor)' })).toEqual({ values: { ac: 15 }, unmapped: ['(natural armor)'] });
  });

  it('hands the bracket to the field the template\'s pattern puts there', () => {
    expect(settled({ hp: '52 (7d8 + 21) and more' })).toEqual({ values: { hp: 52, hit_dice: '7d8 + 21' }, unmapped: ['and more'] });
  });

  it('hands the rest to a field it names', () => {
    expect(settled({ hp: '10; Senses darkvision 60 ft.' }).values).toEqual({ hp: 10, senses: 'darkvision 60 ft.' });
  });

  it('keeps a value another one qualifies as printed', () => {
    expect(settled({ ac: '12 (15 with a spell)', hp: '30 + 10 per level' })).toEqual({ values: { ac: '12 (15 with a spell)', hp: '30 + 10 per level' }, unmapped: [] });
  });

  it('sets a part after a semicolon apart even when it holds a number', () => {
    expect(settled({ ac: '13; Hit Dice 3' }).values).toEqual({ ac: 13, hit_dice: '3' });
  });

  it('reads the number after the dice where it is the average they roll, the dice into the hit dice where they are empty', () => {
    expect(settled({ hp: '4d8 (18)' }).values).toEqual({ hp: 18, hit_dice: '4d8' });
    expect(settled({ hp: '2d8 + 2 (11)', hit_dice: '2' }).values).toEqual({ hp: 11, hit_dice: '2' });
  });

  it('reads dice and their average so in the hit points only: any other number field keeps them as printed, marked as not fitting', () => {
    expect(settledDrafts({ ac: '2d6 (7)' }).all().map((draft) => [draft.key, draft.value, draft.misfit !== undefined])).toEqual([['ac', '2d6 (7)', true]]);
  });

  it('keeps dice with a number in brackets that is not their average as printed', () => {
    expect(settled({ hp: '4d8 (20)', ac: '1d6 (3 per level)' }).values).toEqual({ hp: '4d8 (20)', ac: '1d6 (3 per level)' });
  });

  it('keeps a word printed in the value\'s place as printed', () => {
    expect(settled({ ac: '–', hp: 'varies' })).toEqual({ values: { ac: '–', hp: 'varies' }, unmapped: [] });
  });
});
