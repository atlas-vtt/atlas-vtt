import type { ArtChoice } from '../../atlas/atlasLibrary';
import type { DraftArt } from './bookDraft';

/**
 * A statblock's art for what the user chose in Atlas's token panel: a token of the library is used
 * as it is, a picture of the vault where it is, and removing takes the art away. Pure.
 */
export function chosenArt(choice: ArtChoice): DraftArt | null {
  switch (choice.kind) {
    case 'token': return { kind: 'library', tokenId: choice.tokenId, imagePath: choice.imagePath, linksNote: choice.linkedNote !== null };
    case 'image': return { kind: 'vault', path: choice.path };
    case 'remove': return null;
  }
}
