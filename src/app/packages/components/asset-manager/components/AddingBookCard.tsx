import React, { useId, useState } from 'react';
import type { BookAsset } from '../types';
import { t } from '../../../../i18n';
import type { CardSlot } from './GridCells';
import { BookProgress, CoverSkeleton } from './BookCover';

/** How far an add has come as its bar shows it: never less than it showed before, and nothing while the add waits its turn. */
function useRisingShare(progress: number | null): number | null {
  const [highest, setHighest] = useState(progress);
  if (progress === null) return null;
  if (highest === null || progress > highest) {
    setHighest(progress);
    return progress;
  }
  return highest;
}

/**
 * A book its provider is still adding: the pending look of a card whose art is being made, with the book's name where
 * its cover will be and a bar for how far the add has come where the provider says. It is no book of the library yet,
 * so it takes no press, has no menu and cannot be selected; it is an option of the grid all the same, so the arrows
 * pass over it and assistive tech hears it is being added.
 */
export function AddingBookCard({ asset, tabbable, position, setSize }: { asset: BookAsset } & CardSlot): React.JSX.Element {
  const statusId = useId();
  const progress = useRisingShare(asset.adding?.progress ?? null);
  return (
    <div
      className="atlas-asset-card atlas-asset-card--adding"
      data-type="books"
      data-asset-id={asset.id}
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
        <CoverSkeleton name={asset.name} />
        <BookProgress name={asset.name} progress={progress} />
      </div>
      <span id={statusId} hidden>{t('am.card.addingBook')}</span>
    </div>
  );
}
