import React from 'react';
import { Plus } from 'lucide-react';
import { t } from '../../../i18n';
import type { OfferedPart } from '../../../textReader/teach/boxes/boxTypes';
import { Button } from '../../common/primitives';
import { placed, type PageSize } from '../../read/placed';
import { useExtraction } from '../useExtraction';
import { useBookView } from './BookContext';

/** A place on the page the statblock shown may go on at, faintly outlined, with the one way to take it: the box the user drew holds nothing of it until then. */
export function OfferedPlace({ statblockId, offer, page }: { statblockId: string; offer: OfferedPart; page: PageSize }): React.JSX.Element {
  const { frames } = useExtraction();
  const { dispatch } = useBookView();
  return (
    <div className="asi-book-drawn-box asi-book-drawn-box--offered" style={placed(offer.rect, page)}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        // A press here takes the place: it marks no words under it.
        onPointerDown={(event) => event.stopPropagation()}
        onClick={() => {
          frames.takeOffer(statblockId, offer);
          dispatch({ type: 'boxed', id: statblockId });
        }}
      >
        <Plus aria-hidden />{t('book.box.addPart')}
      </Button>
    </div>
  );
}
