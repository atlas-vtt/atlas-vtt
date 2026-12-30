import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { App } from 'obsidian';
import type { ArtChoice } from '../../../atlas/atlasLibrary';
import { chosenArt } from '../../../scanJob/book/artChoice';
import type { DraftArt } from '../../../scanJob/book/bookDraft';
import { artKey } from '../../../scanJob/book/bookPlan';
import { pictureBlob } from '../../../scanJob/book/pictures';
import type { CutOuts } from '../../../cutOut/work/CutOuts';
import type { PdfDocument } from '../../../book/pdfDocument';
import { useBookWork } from '../useExtraction';
import type { ArtMaker } from './artSources';
import { useBookView } from './BookContext';

/** Device pixels on the side of a page square's picture: enough for the sheet's socket and the boxes' marks on a sharp screen. */
const ART_SIDE = 256;

/** Art's addresses as the book makes them: a vault file's resource path, a page square drawn from the book's PDF. */
export function bookArtMaker(app: App, pdf: Pick<PdfDocument, 'pageImage'>, cutOuts: Pick<CutOuts, 'token'> | null = null): ArtMaker {
  return {
    vaultSrc: (path) => {
      const file = app.vault.getFileByPath(path);
      return file ? app.vault.getResourcePath(file) : null;
    },
    cropPicture: async (crop, signal) => {
      const cut = crop.cut ? await cutOuts?.token(crop, null, ART_SIDE) : null;
      return cut ? new Blob([cut.image], { type: 'image/png' }) : pictureBlob(await pdf.pageImage(crop.page, crop.rect, ART_SIDE / Math.max(1, crop.rect[2] - crop.rect[0]), signal));
    },
  };
}

/** The address a statblock's art is shown by while the component shows it. */
export function useArtSrc(art: DraftArt | null): string | null {
  const { art: sources } = useBookView();
  const key = art ? artKey(art) : null;
  // `key` stands for the art.
  useEffect(() => (art ? sources.retain(art) : undefined), [sources, key]);
  return useSyncExternalStore(sources.subscribe, () => sources.src(art));
}

/** Where Atlas's token panel hands the statblock's art: a token of the library, a picture of the vault, or none. */
export function useArtChoice(statblockId: string): (choice: ArtChoice) => void {
  const work = useBookWork();
  return useCallback((choice: ArtChoice) => work.book.edit({ type: 'setArt', id: statblockId, art: chosenArt(choice) }), [work, statblockId]);
}
