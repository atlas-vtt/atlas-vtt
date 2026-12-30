import type { ArtChoice } from '../../atlas/atlasLibrary';
import type { DraftArt } from './bookDraft';

/**
 * A statblock's art for what the user chose in Atlas's token panel: a picture of the vault where it is, of a token of the
 * library its picture alone, as the statblock's own token is made from it and that one stays as it is. Removing takes
 * the art away. Pure.
 */
export function chosenArt(choice: ArtChoice): DraftArt | null {
  switch (choice.kind) {
    case 'token': return { kind: 'vault', path: choice.imagePath };
    case 'image': return { kind: 'vault', path: choice.path };
    case 'remove': return null;
  }
}
