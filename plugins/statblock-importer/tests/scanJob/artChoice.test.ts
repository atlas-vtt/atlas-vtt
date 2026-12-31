import { describe, expect, it } from 'vitest';
import { chosenArt } from '../../src/scanJob/book/artChoice';

describe('art chosen in Atlas\'s token panel', () => {
  it('is the picture alone of a token of the library, linked to a note or not', () => {
    for (const linkedNote of [null, 'Bestiary/Bog hag.md']) {
      expect(chosenArt({ kind: 'token', tokenId: 'old1', imagePath: 'atlas-vtt/assets/ooze.png', name: 'Grey ooze', linkedNote })).toEqual({ kind: 'vault', path: 'atlas-vtt/assets/ooze.png', token: 'old1' });
    }
  });

  it('is a picture of the vault where it is, and none once removed', () => {
    expect(chosenArt({ kind: 'image', path: 'Art/ooze.png' })).toEqual({ kind: 'vault', path: 'Art/ooze.png' });
    expect(chosenArt({ kind: 'remove' })).toBeNull();
  });
});
