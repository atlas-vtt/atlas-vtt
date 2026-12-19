// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_D: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-d',
  name: 'Known layout D',
  recognise: {
    fonts: ['ParadigmPro-Bold', 'ParadigmPro-Regular'],
    labels: ['dex', 'hp', 'str', 'wil'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'block',
      start: 'ParadigmPro-Bold|11|20150b',
      signature: ['dex', 'hp', 'str', 'wil'],
      labels: [],
      slots: [],
      entries: [],
      rareLabels: [],
      descriptionLook: null,
      entryLook: null,
      rest: { label: 'attacks', type: 'text' },
      freeText: { target: { label: 'description', type: 'markdown' }, bullet: true },
      besideLabels: true,
      skipped: false,
    },
  ],
  fieldOrder: [{ variant: 'a', labels: ['hp', 'armor', 'str', 'dex', 'wil'] }],
  meaningHints: [{ label: 'hp', meaning: 'hit-points' }, { label: 'armor', meaning: 'armor' }],
  art: null,
};
