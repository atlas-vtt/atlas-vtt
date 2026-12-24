/**
 * The book provider ids Atlas knows by name. Atlas's books file (`atlas-vtt/.atlas-data/books.json`) records each
 * book's provider by its plugin id; a provider whose plugin changed its id keeps its books only through the map of
 * former ids, so neither side of it is ever taken away.
 */
import { describe, expect, it } from 'vitest';
import { RENAMED_BOOK_PROVIDERS, currentProviderId } from '../../../src/app/books/bookProviderIds';
import { OPTIONAL_MODULES } from '../../../src/app/modules/optionalModules';
import { expectStoredIds } from './storedIdList';

const FORMER_PROVIDER_IDS = ['atlas-statblock-importer'];
const CURRENT_PROVIDER_IDS = ['atlas-books'];

describe('book provider ids', () => {
  it('keeps every former id of a provider, and the id it has now', () => {
    const list = { namedBy: 'Atlas\'s books file (`provider` in `books.json`)', retiredThrough: 'Map the former id to the new one in RENAMED_BOOK_PROVIDERS (`src/app/books/bookProviderIds.ts`).' };
    expectStoredIds({ ...list, what: 'Former book provider ids' }, [...RENAMED_BOOK_PROVIDERS.keys()], FORMER_PROVIDER_IDS);
    expectStoredIds({ ...list, what: 'Current book provider ids' }, [...new Set(RENAMED_BOOK_PROVIDERS.values())], CURRENT_PROVIDER_IDS);
  });

  it('reads a former id as the current one, which is the plugin the Books tab offers to install', () => {
    expect(FORMER_PROVIDER_IDS.map(currentProviderId)).toEqual(['atlas-books']);
    expect(CURRENT_PROVIDER_IDS.map(currentProviderId)).toEqual(CURRENT_PROVIDER_IDS);
    expect(OPTIONAL_MODULES.find((module) => module.tab === 'books')?.pluginId).toBe('atlas-books');
  });
});
