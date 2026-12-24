import { describe, expect, it } from 'vitest';
import { chosenArt } from '../../src/scanJob/book/artChoice';

describe('art chosen in Atlas\'s token panel', () => {
  it('is the library token itself, marked as linking a note where it linked one', () => {
    expect(chosenArt({ kind: 'token', tokenId: 'old1', imagePath: 'atlas-vtt/assets/ooze.png', name: 'Grey ooze', linkedNote: null }))
      .toEqual({ kind: 'library', tokenId: 'old1', imagePath: 'atlas-vtt/assets/ooze.png', linksNote: false });
    expect(chosenArt({ kind: 'token', tokenId: 'old2', imagePath: 'atlas-vtt/assets/hag.png', name: 'Bog hag', linkedNote: 'Bestiary/Bog hag.md' }))
      .toEqual({ kind: 'library', tokenId: 'old2', imagePath: 'atlas-vtt/assets/hag.png', linksNote: true });
  });

  it('is a picture of the vault where it is, and none once removed', () => {
    expect(chosenArt({ kind: 'image', path: 'Art/ooze.png' })).toEqual({ kind: 'vault', path: 'Art/ooze.png' });
    expect(chosenArt({ kind: 'remove' })).toBeNull();
  });
});
