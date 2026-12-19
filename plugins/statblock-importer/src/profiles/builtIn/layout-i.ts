// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_I: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-i',
  name: 'Known layout I',
  recognise: {
    fonts: ['Montserrat-Bold~52', 'Montserrat-Italic', 'Montserrat-Regular~50'],
    labels: ['ac', 'al', 'atk', 'c', 'ch', 'd', 'hp', 'i', 'lv', 'mv', 's', 'w'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'JSL-Blackletter~37|14|ffffff',
      signature: ['ac', 'al', 'atk', 'c', 'ch', 'd', 'hp', 'i', 'lv', 'mv', 's', 'w'],
      labels: [],
      slots: [],
      entries: [{ head: null, target: { label: 'traits', type: 'entries' } }],
      rareLabels: [],
      descriptionLook: 'Montserrat-Italic|0|i',
      entryLook: 'Montserrat-Bold#0',
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
  ],
  fieldOrder: [{ variant: 'a', labels: ['ac', 'hp', 'atk', 'mv', 's', 'd', 'c', 'i', 'w', 'ch', 'al', 'lv'] }],
  meaningHints: [
    { label: 'ac', meaning: 'armor' },
    { label: 'hp', meaning: 'hit-points' },
    { label: 'lv', meaning: 'rating' },
  ],
  art: null,
};
