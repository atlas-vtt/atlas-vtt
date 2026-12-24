import { describe, expect, it } from 'vitest';
import type { AnyAsset, BookAsset } from '../../../src/app/packages/components/asset-manager/types';
import { onListedShelf } from '../../../src/app/packages/components/asset-manager/utils/bookCards';
import { coverShape, heightShare } from '../../../src/app/packages/components/asset-manager/utils/coverFormats';

const TALL = coverShape(1, 2);
const LETTER = coverShape(8.5, 11);

/** A book card as `useBookCards` gives it: on the shelf of its collection's tallest cover. */
function book(id: string, cover = LETTER): BookAsset {
  return { id, name: id, type: 'books', thumbnailUrl: '', tags: [], folderId: null, modifiedAt: 0, status: null, cover, shelf: heightShare(TALL) };
}

describe('the shelf the books listed stand on', () => {
  it('is the tallest cover listed, so a search\'s shorter covers stand under no empty room', () => {
    const listed = onListedShelf([book('a'), book('b')]);
    expect(listed.map((asset) => (asset.type === 'books' ? asset.shelf : null))).toEqual([heightShare(LETTER), heightShare(LETTER)]);
  });

  it('keeps the cards that stand on it already as they are', () => {
    const all: AnyAsset[] = [book('a'), book('tall', TALL)];
    const listed = onListedShelf(all);
    expect(listed.every((asset, at) => asset === all[at])).toBe(true);
  });
});
