// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_H: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-h',
  name: 'Known layout H',
  recognise: {
    fonts: ['CreditValley-bold~38', 'CreditValley~36'],
    labels: [
      'armour',
      'blind',
      'climb',
      'damage',
      'experience points',
      'hit dice',
      'hit points',
      'morale',
      'move',
      'number encountered',
      'smells',
      'sounds',
    ],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'CreditValley-bold~38|28|000000',
      signature: [
        'armour',
        'blind',
        'climb',
        'damage',
        'experience points',
        'hit dice',
        'hit points',
        'morale',
        'move',
        'number encountered',
        'smells',
        'sounds',
      ],
      labels: [],
      slots: [],
      entries: [{ head: null, target: { label: 'special abilities', type: 'entries' } }],
      rareLabels: [],
      descriptionLook: null,
      entryLook: 'CreditValley-bold#16777215',
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
  ],
  fieldOrder: [
    {
      variant: 'a',
      labels: [
        'armour',
        'hit dice',
        'hit points',
        'move',
        'climb',
        'damage',
        'number encountered',
        'blind',
        'experience points',
        'morale',
        'smells',
        'sounds',
      ],
    },
  ],
  meaningHints: [
    { label: 'armour', meaning: 'armor' },
    { label: 'hit dice', meaning: 'rating' },
    { label: 'hit points', meaning: 'hit-points' },
  ],
  art: null,
};
