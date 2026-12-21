// SPDX-License-Identifier: AGPL-3.0-only
import type { ReadingProfile } from '../profileTypes';

/**
 * A known layout (plan §4.4): fonts, label words in book order, looks and the rules of one layout's
 * statblocks, made from a reading of the corpus after one seed per kind. Layout facts only, never
 * the book's text. Made by `tests/corpus/profiles.corpus.test.ts`; review before committing.
 */
export const LAYOUT_G: ReadingProfile = {
  format: 'atlas-reading-profile',
  version: 1,
  id: 'builtin:layout-g',
  name: 'Known layout G',
  recognise: {
    fonts: ['FuturaPT-Book~43'],
    labels: ['ac', 'atk', 'dmg', 'hd', 'inst', 'ml', 'move', 'save', 'shock', 'skill'],
    minScore: 0.75,
  },
  glyphs: [],
  variants: [
    {
      id: 'a',
      shape: 'table-row',
      start: 'table',
      signature: ['ac', 'atk', 'dmg', 'hd', 'inst', 'ml', 'move', 'save', 'shock', 'skill'],
      labels: [],
      slots: [{ look: 'table-title', nth: 0, target: { label: 'group', type: 'text' }, shape: 'title|words|' }],
      entries: [],
      rareLabels: [],
      descriptionLook: null,
      entryLook: null,
      rest: null,
      freeText: null,
      besideLabels: false,
      skipped: false,
    },
  ],
  fieldOrder: [
    { variant: 'a', labels: ['hd', 'ac', 'atk', 'dmg', 'shock', 'move', 'ml', 'inst', 'skill', 'save'] },
  ],
  meaningHints: [{ label: 'hd', meaning: 'rating' }, { label: 'ac', meaning: 'armor' }],
  art: null,
};
