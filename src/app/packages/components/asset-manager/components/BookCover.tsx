import React from 'react';
import type { BookAsset } from '../types';
import { ProgressBar } from '../../primitives/ProgressBar';
import { Skeleton } from '../../primitives/Skeleton';
import { heightShare } from '../utils/coverFormats';
import { t } from '../../../../i18n';

/** Steps the bar counts a reading's share in. */
const STEPS = 100;

/** How far a book's reading or add has come as a thin bar along the cover's foot; nothing where there is no share. */
export function BookProgress({ name, progress }: { name: string; progress: number | null }): React.JSX.Element | null {
  if (progress === null) return null;
  return <ProgressBar className="atlas-asset-book-progress" value={Math.round(progress * STEPS)} max={STEPS} label={name} />;
}

/**
 * A book card is its cover alone: what its provider says of it is in the card's tooltip and description
 * (`AssetCard`, `bookStatusLine`); on the cover, a reading that runs is a thin bar along its foot, and a book not
 * opened since it was added a quiet word in its top corner. Inside the art well, hidden from assistive tech.
 */
export function BookMarks({ book }: { book: BookAsset }): React.JSX.Element {
  return (
    <>
      <BookProgress name={book.name} progress={book.status?.progress ?? null} />
      {/* Drawn from the attribute, so the option's visible text stays its name, as the map's kind is. */}
      {book.status?.unopened && <span className="atlas-asset-book-new" data-label={t('am.card.newBook')} />}
    </>
  );
}

/** What a book card's tooltip and description say under its name: that it is new, and its provider's line. */
export function bookStatusLine(book: BookAsset): string {
  return [book.status?.unopened ? t('am.card.newBook') : '', book.status?.line ?? ''].filter(Boolean).join(' · ');
}

/**
 * A book's place in its grid cell (`_book-cards.scss`): its cover's height as a share of its width, and how far it
 * stands below the cell's top so it stands at the foot of a cell as tall as the collection's tallest cover. Set on the
 * cell, not the card: a book's card takes the cell of the add that brought it, and a shape still growing there goes on
 * growing under the new card.
 */
export function bookCellStyle(book: BookAsset): Record<'--atlas-cover-share' | '--atlas-cover-drop', number> {
  return {
    '--atlas-cover-share': heightShare(book.cover),
    '--atlas-cover-drop': Math.max(0, book.shelf - heightShare(book.cover)),
  };
}

/** A cover not there yet: the pending look of art being made, with the book's name over it. */
export function CoverSkeleton({ name }: { name: string }): React.JSX.Element {
  return (
    <>
      <Skeleton className="atlas-asset-card-art-skeleton" live />
      <BookPlaceholder name={name} />
    </>
  );
}

/** A cover not drawn yet: the book's name stands in its place, so the book is still told apart from the others. */
export function BookPlaceholder({ name }: { name: string }): React.JSX.Element {
  return (
    <div className="atlas-asset-book-placeholder">
      <span className="atlas-asset-book-placeholder__name">{name}</span>
    </div>
  );
}
