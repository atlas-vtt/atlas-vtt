import React, { useMemo } from 'react';
import type { SheetArt } from '../../../atlas/atlasLibrary';
import type { StatblockTemplate } from '../../../atlasModel/statblocks/model/templateTypes';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { useBookView, useDraft } from './BookContext';
import { CardValues } from './CardValues';
import { PrintedStatblock } from './PrintedStatblock';
import { TokenLine } from './TokenLine';
import { useOwnActions } from './useFixActions';
import { useArtChoice, useArtSrc } from './useBookArt';

/**
 * The statblock open in the strip, and nothing else: drawn and edited by Atlas's sheet as its note will show it, its art
 * in the sheet's Image block, chosen in Atlas's token panel. On a book read by its own print the token's numbers stand
 * above the sheet, each beside its print, and the printed statblock below it. Its tick, its template and the art cropped
 * from the page are on its box.
 */
export function StatblockCard({ statblock, template }: { statblock: DraftStatblock; template: StatblockTemplate }): React.JSX.Element {
  const { dispatch } = useBookView();
  const { id } = statblock;
  const { collectionId } = useDraft();
  const src = useArtSrc(statblock.art);
  const imagePath = statblock.art?.kind === 'vault' ? statblock.art.path : null;
  const onChoose = useArtChoice(statblock.id);
  const own = useOwnActions();
  const pick = useMemo(() => ({ label: t('book.art.fromPage'), run: () => dispatch({ type: 'pickArt', statblockId: id }) }), [dispatch, id]);
  // Atlas's panel lists the tokens of the collection the book imports into, else of Atlas's default one.
  const art = useMemo((): SheetArt => ({ src, ...(imagePath !== null ? { imagePath } : {}), ...(collectionId !== null ? { collectionId } : {}), pick, onChoose }), [src, imagePath, collectionId, pick, onChoose]);
  return (
    <article
      className="asi-book-statblock"
      aria-label={statblockName(statblock) ?? t('scan.unnamed')}
      onPointerEnter={() => dispatch({ type: 'hover', id: statblock.id })}
      onPointerLeave={() => dispatch({ type: 'hover', id: null })}
    >
      {own && <TokenLine statblock={statblock} actions={own} />}
      <CardValues statblock={statblock} fields={template.fields} art={art} />
      {own && <PrintedStatblock statblock={statblock} />}
    </article>
  );
}
