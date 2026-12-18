import React, { useId } from 'react';
import type { BookAsset } from '../types';
import { Skeleton } from '../../primitives/Skeleton';
import { t } from '../../../../i18n';
import type { CardSlot } from './GridCells';
import { BookPlaceholder, BookProgress, bookCardStyle } from './BookCover';

/**
 * A book its provider is still adding: the pending look of a card whose art is being made, with the book's name where
 * its cover will be and a bar for how far the add has come where the provider says. It is no book of the library yet,
 * so it takes no press, has no menu and cannot be selected; it is an option of the grid all the same, so the arrows
 * pass over it and assistive tech hears it is being added.
 */
export function AddingBookCard({ asset, tabbable, position, setSize }: { asset: BookAsset } & CardSlot): React.JSX.Element {
  const statusId = useId();
  const progress = asset.adding?.progress ?? null;
  return (
    <div
      className="atlas-asset-card atlas-asset-card--adding"
      data-type="books"
      data-asset-id={asset.id}
      style={bookCardStyle(asset)}
      role="option"
      aria-label={asset.name}
      aria-describedby={statusId}
      aria-selected={false}
      aria-disabled
      aria-busy
      tabIndex={tabbable ? 0 : -1}
      aria-posinset={position}
      aria-setsize={setSize}
    >
      <div className="atlas-asset-card-thumb" aria-hidden="true">
        <Skeleton className="atlas-asset-card-art-skeleton" live />
        <BookPlaceholder name={asset.name} />
        <BookProgress name={asset.name} progress={progress} />
      </div>
      <span id={statusId} hidden>{t('am.card.addingBook')}</span>
    </div>
  );
}
