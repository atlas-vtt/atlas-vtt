import { useEffect, useRef, useState } from 'react';
import type { PdfDocument } from '../../book/pdfDocument';
import { pagePictures, type PagePicture } from '../../read/pagePictures';

/** No pictures, where a page has none or they are not known yet. */
export const NO_PICTURES: readonly PagePicture[] = [];

/**
 * The pictures of the pages shown, asked of the PDF's worker once per page while the show tool is on (its images'
 * places alone, none decoded); a page whose images cannot be told has none, and the box is the way on it.
 */
export function usePagePictures(document: Pick<PdfDocument, 'imageDraws' | 'pageSize'>, pages: readonly number[]): ReadonlyMap<number, readonly PagePicture[]> {
  const [known, setKnown] = useState<ReadonlyMap<number, readonly PagePicture[]>>(() => new Map());
  const asked = useRef(new Set<number>());
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const wanted = pages.join(',');
  useEffect(() => {
    for (const page of wanted ? wanted.split(',').map(Number) : []) {
      if (asked.current.has(page) || !document.imageDraws) continue;
      asked.current.add(page);
      document.imageDraws(page).then(
        (draws) => pagePictures(draws, document.pageSize(page)).pictures,
        (error: unknown) => {
          console.warn('[Atlas Statblock Importer] The pictures of a page could not be told', error);
          return NO_PICTURES;
        },
      ).then((pictures) => {
        if (live.current) setKnown((now) => new Map(now).set(page, pictures));
      }, () => undefined);
    }
  }, [document, wanted]);
  return known;
}
