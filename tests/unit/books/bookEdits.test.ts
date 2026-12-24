import { describe, expect, it } from 'vitest';
import type { BookMap } from '../../../src/app/books/BookStore';
import type { BookAsset } from '../../../src/app/books/bookTypes';
import { moveBooks, placeBooks, removeBooks, renameBook, retagBooks, returnBooks, setBookTags, upsertBook } from '../../../src/app/books/bookEdits';
import { bookName } from '../../../src/app/books/bookTypes';
import type { PlacementContext } from '../../../src/app/books/bookPlacement';

const context: PlacementContext = {
  collections: [{ id: 'Default', uid: 'u-default' }, { id: 'Monsters', uid: 'u-monsters' }],
  defaultId: 'Default',
};

const book = (fields: Partial<BookAsset> = {}): BookAsset => ({
  id: 'a1', type: 'book', name: 'Field Guide', customName: null, collection: 'Monsters', collectionUid: 'u-monsters', tags: [],
  createdAt: 1, modifiedAt: 1, coverPath: null, pdfPath: 'Books/Field Guide.pdf', aspect: null, provider: 'reader', ...fields,
});

const books = (...list: BookAsset[]): BookMap => new Map(list.map((each) => [each.id, each]));

describe('a provider\'s book taken in', () => {
  it('goes to the collection it names, and keeps its tags and when it came when it comes again', () => {
    const shelf = books(book({ tags: ['Bestiary'], coverPath: null }));
    const taken = upsertBook(shelf, { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: 'covers/a1.png', pdfPath: 'Books/Field Guide.pdf', workedAt: null }, 'reader', context, 50);
    expect(taken).toMatchObject({ collection: 'Monsters', collectionUid: 'u-monsters', tags: ['Bestiary'], createdAt: 1, modifiedAt: 50, coverPath: 'covers/a1.png' });
    expect(shelf.get('a1')).toBe(taken);
  });

  it('is left as it is when nothing it says changed', () => {
    const stored = book();
    const shelf = books(stored);
    expect(upsertBook(shelf, { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: 'Books/Field Guide.pdf', workedAt: null }, 'reader', context, 50)).toBe(stored);
  });

  it('takes when it was last worked on as its modified date, which a later change in Atlas and a cover drawn never move back', () => {
    const shelf = books(book({ modifiedAt: 10 }));
    const input = { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: 'Books/Field Guide.pdf', workedAt: 40 };
    expect(upsertBook(shelf, input, 'reader', context, 99).modifiedAt).toBe(40);
    expect(upsertBook(shelf, { ...input, coverPath: 'covers/a1.png', workedAt: 20 }, 'reader', context, 99)).toMatchObject({ coverPath: 'covers/a1.png', modifiedAt: 40 });
    expect(upsertBook(shelf, { ...input, id: 'b2', workedAt: 30 }, 'reader', context, 99)).toMatchObject({ createdAt: 99, modifiedAt: 30 });
  });

  it('stays where it is when it names a collection the library does not hold, and goes to the default one when new', () => {
    const shelf = books(book());
    expect(upsertBook(shelf, { id: 'a1', name: 'Field Guide', collectionId: 'Gone', coverPath: null, pdfPath: null, workedAt: null }, 'reader', context, 2).collection).toBe('Monsters');
    expect(upsertBook(shelf, { id: 'b2', name: 'Atlas', collectionId: 'Gone', coverPath: null, pdfPath: null, workedAt: null }, 'reader', context, 2)).toMatchObject({ collection: 'Default', collectionUid: 'u-default' });
  });
});

describe('the user\'s name for a book', () => {
  const input = { id: 'a1', name: 'Field Guide', collectionId: 'Monsters', coverPath: null, pdfPath: 'Books/Field Guide.pdf', workedAt: null };

  it('is shown instead of the provider\'s, and outlives every upsert, the provider\'s new name included', () => {
    const shelf = books(book());
    renameBook(shelf, 'a1', '  Monster Manual ', 5);
    upsertBook(shelf, input, 'reader', context, 6);
    const renamedByProvider = upsertBook(shelf, { ...input, name: 'Field Guide (2nd printing)' }, 'reader', context, 7);
    expect(renamedByProvider).toMatchObject({ name: 'Field Guide (2nd printing)', customName: 'Monster Manual' });
    expect(bookName(renamedByProvider)).toBe('Monster Manual');
  });

  it('gives way to the provider\'s name again when cleared, or set to the provider\'s own', () => {
    const shelf = books(book({ customName: 'Monster Manual' }));
    expect(renameBook(shelf, 'a1', '   ', 5)).toMatchObject({ customName: null, modifiedAt: 5 });
    expect(bookName(shelf.get('a1')!)).toBe('Field Guide');
    renameBook(shelf, 'a1', 'Monster Manual', 6);
    expect(renameBook(shelf, 'a1', 'Field Guide', 7)?.customName).toBeNull();
    upsertBook(shelf, { ...input, name: 'Field Guide (2nd printing)' }, 'reader', context, 8);
    expect(bookName(shelf.get('a1')!)).toBe('Field Guide (2nd printing)');
  });

  it('changes nothing when it stays as it was, or the book is gone', () => {
    const stored = book({ customName: 'Monster Manual' });
    const shelf = books(stored);
    expect(renameBook(shelf, 'a1', 'Monster Manual', 5)).toBe(stored);
    expect(renameBook(shelf, 'gone', 'Atlas', 5)).toBeNull();
    expect(shelf.get('a1')).toBe(stored);
  });
});

describe('books placed against the collections', () => {
  it('follow their collection to its new name by its uid, and fall back to the default collection when it is gone', () => {
    const shelf = books(book(), book({ id: 'b2', collection: 'Lost', collectionUid: 'u-lost' }));
    const renamed: PlacementContext = { collections: [{ id: 'Default', uid: 'u-default' }, { id: 'Beasts', uid: 'u-monsters' }], defaultId: 'Default' };
    const moved = placeBooks(shelf, renamed, 9);
    expect(moved.map((each) => [each.id, each.collection])).toEqual([['a1', 'Beasts'], ['b2', 'Default']]);
    expect(shelf.get('a1')).toMatchObject({ collection: 'Beasts', collectionUid: 'u-monsters', modifiedAt: 9 });
    expect(placeBooks(shelf, renamed, 10)).toEqual([]);
  });

  it('take the uid a collection was given since, keeping their place, without counting as moved', () => {
    const shelf = books(book({ collectionUid: 'u-old' }));
    expect(placeBooks(shelf, context, 9)).toEqual([]);
    expect(shelf.get('a1')).toMatchObject({ collection: 'Monsters', collectionUid: 'u-monsters', modifiedAt: 1 });
  });
});

describe('the user\'s changes to books', () => {
  it('moves only the books not already in the collection', () => {
    const shelf = books(book(), book({ id: 'b2', collection: 'Default', collectionUid: 'u-default' }));
    expect(moveBooks(shelf, ['a1', 'b2'], { id: 'Default', uid: 'u-default' }, 5).map((each) => each.id)).toEqual(['a1']);
    expect(shelf.get('a1')).toMatchObject({ collection: 'Default', collectionUid: 'u-default', modifiedAt: 5 });
  });

  it('sets tags, and rewrites the tags of one collection\'s books', () => {
    const shelf = books(book(), book({ id: 'b2', collection: 'Default', tags: ['Bestiary'] }));
    setBookTags(shelf, [{ id: 'a1', tags: ['Bestiary', 'Undead'] }], 3);
    retagBooks(shelf, 'Monsters', (tags) => tags.filter((tag) => tag !== 'Bestiary'), 4);
    expect(shelf.get('a1')?.tags).toEqual(['Undead']);
    expect(shelf.get('b2')?.tags).toEqual(['Bestiary']);
  });

  it('removes the books named and returns those that were there', () => {
    const shelf = books(book(), book({ id: 'b2', collection: 'Default' }));
    expect(removeBooks(shelf, ['a1', 'gone']).map((each) => each.id)).toEqual(['a1']);
    expect([...shelf.keys()]).toEqual(['b2']);
  });

  it('puts books taken out back, and leaves a book handed in again as it came where the one returning adds nothing to it', () => {
    const came = book({ name: 'Field Guide 2e' });
    const named = book({ id: 'b2', name: 'Atlas', tags: ['Maps'] });
    const shelf = books(came, named);
    returnBooks(shelf, [book(), book({ id: 'b2', customName: 'My Atlas' }), book({ id: 'c3' })]);
    expect(shelf.get('a1')).toBe(came);
    expect(shelf.get('b2')).toEqual({ ...named, customName: 'My Atlas' });
    expect(shelf.get('c3')).toEqual(book({ id: 'c3' }));
  });
});
