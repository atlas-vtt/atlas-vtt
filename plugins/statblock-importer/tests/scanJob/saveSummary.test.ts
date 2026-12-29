import { describe, expect, it } from 'vitest';
import type { LibraryToken, SavedRecord, WrittenFile } from '../../src/scanJob/book/bookDraft';
import { book } from './bookSaveSupport';
import { saveSummary } from '../../src/scanJob/book/saveSummary';

const note = (id: string, written = 'w1'): WrittenFile => ({ of: { kind: 'note', id }, path: `Deep Dwellers/${id}.md`, written, made: 'm1' });
const token = (kind: 'art' | 'token', id: string, tokenId: string): LibraryToken => ({ of: { kind, id }, tokenId, imagePath: `atlas-vtt/assets/${tokenId}.webp`, made: { art: 'a', name: id, statblockPath: null } });
const NONE = { patched: [], conflicts: [], keptPictures: [] };

function summary(before: SavedRecord, after: SavedRecord) {
  return saveSummary(before, { ...book(), ...after, folder: 'Deep Dwellers', collectionId: null }, null, NONE);
}

describe('what the saved screen counts', () => {
  it('is what this import wrote again or made, never what it left as an earlier import wrote it', () => {
    const before = { saved: [note('owlbear'), note('pegasus')], library: [] };
    expect(summary(before, { saved: [note('owlbear'), note('pegasus', 'w2'), note('griffon')], library: [] }).statblocks).toBe(2);
    expect(summary(before, before)).toMatchObject({ statblocks: 0, library: null });
  });

  it('counts a token once though a statblock\'s art and a token drawn on its page are both that token', () => {
    const before = { saved: [], library: [token('token', 'drawn', 't9')] };
    const after = { saved: [], library: [token('token', 'drawn', 't9'), token('art', 'pegasus', 't9'), token('art', 'owlbear', 't3')] };
    expect(summary(before, after).library).toEqual({ tokens: 2, collection: null });
  });
});
