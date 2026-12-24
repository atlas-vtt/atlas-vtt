import { describe, expect, it } from 'vitest';
import { BX_CREATURE } from '../../src/atlasModel/statblocks/presets/bxCreature';
import { alignLabels } from '../../src/textReader/align/alignLabels';
import type { LabelStats } from '../../src/textReader/align/labelVocabulary';
import { templateParts } from '../../src/textReader/align/variantContext';

function stats(label: string, samples: readonly string[], records = 20): LabelStats {
  return { label, printed: label.toUpperCase(), records, samples: [...samples], before: new Map(), after: new Map(), rare: 0, shapes: new Map() };
}

describe('aligning labels with fields', () => {
  const parts = templateParts(BX_CREATURE.template);
  const align = (vocabulary: LabelStats[]): Record<string, string | null> => Object.fromEntries(alignLabels({
    vocabulary: new Map(vocabulary.map((entry) => [entry.label, entry])), records: 20, model: parts.model, lexicon: parts.lexicon, readers: parts.readers, scoreLabels: parts.scoreLabels,
  }).map((rule) => [rule.label, rule.field]));

  it('matches abbreviations and full names one to one', () => {
    expect(align([stats('ac', ['as Leather']), stats('hd', ['3']), stats('move', ['standard']), stats('ml', ['8']), stats('number encountered', ['1d6'])]))
      .toEqual({ ac: 'ac', hd: 'hit_dice', move: 'movement', ml: 'morale', 'number encountered': 'number_appearing' });
  });

  it('leaves a label the template has no field for without one', () => {
    expect(align([stats('smells', ['of sulphur']), stats('hit points', ['30'])])).toEqual({ smells: null, 'hit points': 'hp' });
  });

  it('sends the rest of a value-before stat line to the attack field when it holds dice', () => {
    expect(align([stats('_rest', ['bite (d10)', 'claws (d6+d6)'])])).toEqual({ _rest: 'attacks' });
  });

  it('gives a label shortened from a list field\'s name to that list, never one that shares only part of it', () => {
    expect(align([stats('special', ['Quick, its attacks are hard to dodge.']), stats('special attacks', ['Breath once a day.'])]))
      .toEqual({ special: 'traits', 'special attacks': null });
  });
});
