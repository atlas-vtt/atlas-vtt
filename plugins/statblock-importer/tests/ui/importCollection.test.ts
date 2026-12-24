import { describe, expect, it } from 'vitest';
import type { CollectionSummary } from '../../src/atlas/atlasLibrary';
import { chosenOf } from '../../src/extract/importCollection';

const PF2E = 'builtin:lantern';
const COLLECTIONS: readonly CollectionSummary[] = [
  { id: 'c1', name: 'Monsters', systemId: null, roles: null },
  { id: 'c2', name: 'Fenwatch', systemId: PF2E, roles: null },
  { id: 'c3', name: 'Ashfall', systemId: PF2E, roles: null },
];
const library = (defaultId: string) => ({ defaultCollection: () => defaultId });

describe('the collection an import puts its tokens into', () => {
  it('is one of the book\'s game system, Atlas\'s default where that is one, else the first that is', () => {
    expect(chosenOf({ collectionId: null }, COLLECTIONS, library('c1'), PF2E)).toBe('c2');
    expect(chosenOf({ collectionId: null }, COLLECTIONS, library('c3'), PF2E)).toBe('c3');
  });

  it('is the one chosen before, whatever its system, and Atlas\'s default where no collection is of the system', () => {
    expect(chosenOf({ collectionId: 'c1' }, COLLECTIONS, library('c3'), PF2E)).toBe('c1');
    expect(chosenOf({ collectionId: null }, COLLECTIONS, library('c3'), 'builtin:cairn')).toBe('c3');
    expect(chosenOf({ collectionId: null }, COLLECTIONS, library('c3'), null)).toBe('c3');
    expect(chosenOf({ collectionId: null }, [], library('c3'), PF2E)).toBeNull();
  });
});
