import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import { artInToken } from '../../../scanJob/book/ringCrop';
import type { PageBitmap } from '../../../worker/protocol';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { useAtlas, useBookSession } from '../../panel/PanelContext';

/** The whole token's side in CSS pixels, its ring included; the stylesheet gives `.asi-book-token-art` the same. */
const SIDE = 80;

const percent = (fraction: number): string => `${fraction * 100}%`;

/** A screen's pixels a token's picture is drawn for at most: more would hold more for each of a book's tokens than shows. */
const MOST_RATIO = 2;

/** The token's picture, held for it by the book (`TokenPictures`), at `side` device pixels across. */
function useTokenPicture(token: DraftToken, side: number): PageBitmap | null {
  const pictures = useBookSession().tokenPictures;
  const crop = `${token.crop.page}|${token.crop.rect.join(',')}`;
  // `crop` stands for the token's square.
  useEffect(() => pictures.want(token, side), [pictures, token.id, crop, side]);
  const picture = useSyncExternalStore(pictures.subscribe, () => pictures.picture(token.id));
  return useMemo(() => (picture ? { width: picture.width, height: picture.height, bitmap: picture, rgba: null } : null), [picture]);
}

/**
 * A token's square of a page as the token Atlas makes of it: its art round in the opening of Atlas's own ring, where
 * Atlas hands its ring's picture (`--asi-token-ring`, which `TokenRingPicture` sets once for all tokens under it), else
 * round and alone.
 */
export const CropToken = React.memo(function CropToken({ token, label }: { token: DraftToken; label: string }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const ring = useAtlas()?.tokens?.ring ?? null;
  const framed = ring?.picture ? ring : null;
  const art = artInToken(framed);
  const ratio = Math.min(MOST_RATIO, box.current?.win.devicePixelRatio ?? window.devicePixelRatio ?? 1);
  const bitmap = useTokenPicture(token, Math.ceil(SIDE * art.side * ratio));
  return (
    <div ref={box} className="asi-book-token-art">
      <div className="asi-book-token-art__picture" style={{ left: percent(art.left), top: percent(art.top), width: percent(art.side), height: percent(art.side) }}>
        <BitmapCanvas bitmap={bitmap} className="asi-book-token-art__canvas asi-region__canvas" label={label} />
      </div>
      {framed && <div className="asi-book-token-art__ring" aria-hidden="true" />}
    </div>
  );
});

/**
 * Sets the picture of Atlas's token ring for every token drawn under it. Once, and not on each token: the picture is a
 * data URL of some hundred kilobytes, which the browser reads again wherever it is written.
 */
export function TokenRingPicture({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  const picture = useAtlas()?.tokens?.ring?.picture;
  const style = useMemo(() => (picture ? ({ '--asi-token-ring': `url("${picture}")` } as React.CSSProperties) : undefined), [picture]);
  return <div className={className} style={style} {...rest}>{children}</div>;
}
