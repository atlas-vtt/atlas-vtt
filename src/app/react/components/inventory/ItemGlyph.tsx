import React from 'react';
import { ITEM_GLYPHS, type ItemGlyphName } from './itemGlyphs';
import './item-glyph.scss';

/** How many pictures stand in a row of the sheet. */
const PER_ROW = 11;

/** A picture of an item or a slot, in the colour of the text around it. */
export function ItemGlyph({ name, className = '' }: { readonly name: ItemGlyphName; readonly className?: string }): React.JSX.Element {
  const at = ITEM_GLYPHS.indexOf(name);
  return <span aria-hidden="true" className={`atlas-item-glyph ${className}`} style={{ '--atlas-glyph-x': at % PER_ROW, '--atlas-glyph-y': Math.floor(at / PER_ROW) } as React.CSSProperties} />;
}
