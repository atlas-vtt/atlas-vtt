import React, { useMemo } from 'react';
import type { SheetArt } from '../../../atlas/atlasLibrary';
import type { StatblockTemplate } from '../../../atlasModel/statblocks/model/templateTypes';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { useBookView, useDraft } from './BookContext';
import { CardValues } from './CardValues';
import { shownDoubts } from '../../../scanJob/book/doubts';
import { Button } from '../../common/primitives';
import { useTeaches } from '../useExtraction';
import { PrintedStatblock } from './PrintedStatblock';
import { TokenLine } from './TokenLine';
import { useFixActions, useOwnActions } from './useFixActions';
import { useArtChoice, useArtSrc } from './useBookArt';

/**
 * The statblock the strip shows, and nothing else: drawn and edited by Atlas's sheet as its note will
 * show it, its art in the sheet's Image block, chosen in Atlas's token panel, and above it All right,
 * which confirms every value as shown, empty ones empty. On a book read by its own print the token's numbers stand above
 * the sheet, each beside its print, and the printed statblock below it. Its tick, its template and the art cropped
 * from the page are on its box.
 */
export function StatblockCard({ statblock, template }: { statblock: DraftStatblock; template: StatblockTemplate }): React.JSX.Element {
  const { dispatch } = useBookView();
  const { collectionId } = useDraft();
  const src = useArtSrc(statblock.art);
  const onChoose = useArtChoice(statblock.id);
  const actions = useFixActions();
  const teaches = useTeaches();
  const own = useOwnActions();
  // Atlas's panel lists the tokens of the collection the book imports into, else of Atlas's default one.
  const art = useMemo((): SheetArt => ({ src, ...(collectionId !== null ? { collectionId } : {}), onChoose }), [src, collectionId, onChoose]);
  return (
    <article
      className="asi-book-statblock"
      aria-label={statblockName(statblock) ?? t('scan.unnamed')}
      onPointerEnter={() => dispatch({ type: 'hover', id: statblock.id })}
      onPointerLeave={() => dispatch({ type: 'hover', id: null })}
    >
      {((teaches && !own) || shownDoubts(statblock).length > 0) && (
        <div className="asi-book-statblock__head">
          <Button type="button" variant="ghost" size="sm" onClick={() => actions.allRight(statblock)}>{t('ask.allRight')}</Button>
        </div>
      )}
      {own && <TokenLine statblock={statblock} actions={own} />}
      <CardValues statblock={statblock} fields={template.fields} art={art} />
      {own && <PrintedStatblock statblock={statblock} />}
    </article>
  );
}
