/** Atlas's own folder of the vault (Atlas's `ATLAS_VTT_DIR`), where it keeps its collections, templates and data. */
export const ATLAS_FOLDER = 'atlas-vtt';

/**
 * Where the PDF of a book added to a collection from outside the vault is kept: beside the collection's own files, as
 * Atlas keeps each tab's assets (`atlas-vtt/collections/<collection>/<tab>`). A book is no asset: Atlas lists no file
 * there, bundles none of them, and takes the folder to the trash with its collection.
 */
export function collectionBooksFolder(collectionId: string): string {
  return `${ATLAS_FOLDER}/collections/${collectionId}/books`;
}
