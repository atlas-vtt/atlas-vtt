import React from 'react';
import type { BookAsset } from '../types';
import { ProgressBar } from '../../primitives/ProgressBar';
import { heightShare } from '../utils/coverFormats';

/** Steps the bar counts a reading's share in. */
const STEPS = 100;

/**
 * A book card is its cover alone: what its provider says of it is in the card's tooltip and description
 * (`AssetCard`), and a reading that runs is a thin bar along the cover's foot. Inside the art well, hidden from
 * assistive tech.
 */
export function BookProgress({ book }: { book: BookAsset }): React.JSX.Element | null {
  const progress = book.status?.progress ?? null;
  if (progress === null) return null;
  return <ProgressBar className="atlas-asset-book-progress" value={Math.round(progress * STEPS)} max={STEPS} label={book.name} />;
}

/**
 * A book card's place in its cell (`_book-cards.scss`): its cover's shape, and how far it stands below the cell's top
 * so it stands at the foot of a cell as tall as the collection's tallest cover, as a share of the cover's width.
 */
export function bookCardStyle(book: BookAsset): React.CSSProperties {
  return {
    '--atlas-cover-ratio': `${book.cover.width} / ${book.cover.height}`,
    '--atlas-cover-drop': Math.max(0, book.shelf - heightShare(book.cover)),
  } as React.CSSProperties;
}

/** A cover not drawn yet: the book's name stands in its place, so the book is still told apart from the others. */
export function BookPlaceholder({ name }: { name: string }): React.JSX.Element {
  return (
    <div className="atlas-asset-book-placeholder">
      <span className="atlas-asset-book-placeholder__name">{name}</span>
    </div>
  );
}
