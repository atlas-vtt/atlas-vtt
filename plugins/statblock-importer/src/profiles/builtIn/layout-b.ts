// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_B: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-b',
  name: 'Known layout B',
  recognise: {
    fonts: ['GillSans~42', 'Optima-BoldItalic~46', 'Optima-Italic~45', 'Optima-Regular~45'],
    labels: ['ac', 'cr', 'dex', 'hp', 'initiative', 'languages', 'senses', 'skills', 'speed', 'str', 'xp'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'GillSans-SemiBold~45|15|8c2220',
      signature: ['ac', 'cr', 'dex', 'hp', 'initiative', 'languages', 'senses', 'skills', 'speed', 'str', 'xp'],
      labels: [],
      slots: [],
      entries: [{ head: 'actions', target: { label: 'actions', type: 'entries' } }],
      rareLabels: [],
      descriptionLook: null,
      entryLook: 'Optima-BoldItalic#2301728',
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
        'ac',
        'initiative',
        'hp',
        'str',
        'dex',
        'speed',
        'vulnerabilities',
        'skills',
        'resistances',
        'immunities',
        'gear',
        'senses',
        'languages',
        'cr',
        'xp',
      ],
    },
  ],
  meaningHints: [
    { label: 'ac', meaning: 'armor' },
    { label: 'hp', meaning: 'hit-points' },
    { label: 'senses', meaning: 'senses' },
    { label: 'cr', meaning: 'rating' },
    { label: 'initiative', meaning: 'initiative' },
  ],
  art: null,
};
