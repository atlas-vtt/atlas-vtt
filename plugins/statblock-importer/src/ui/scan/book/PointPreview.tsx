import React from 'react';
import type { Rect } from '../../../geometry/rect';
import { placed, type PageSize } from '../../read/placed';
import type { Pointed } from './pointWords';

/** A pointing under way: the drag's box, the words it takes lit as a read value is, and what they write in a chip at the box's corner (`chipText`). */
export function PointPreview({ drag, pointed, text, page }: { drag: Rect; pointed: Pointed; text: string; page: PageSize }): React.JSX.Element {
  return (
    <>
      {pointed.words.map((word, at) => <div key={at} className="asi-book-field-highlight" style={placed(word.rect, page)} aria-hidden="true" />)}
      <div className="asi-book-point" style={placed(drag, page)} aria-hidden="true">
        {text !== '' && <span className="asi-book-point__chip">{text}</span>}
      </div>
    </>
  );
}
