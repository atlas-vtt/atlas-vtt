import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { TokenRing } from '../../../atlas/tokenRing';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import { artInToken } from '../../../scanJob/book/ringCrop';
import type { PageBitmap } from '../../../worker/protocol';
import { cutKey } from '../../../cutOut/cutChoice';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { useBookSession } from '../../panel/PanelContext';
import { useTokenRing } from './useTokenRing';

/** The whole token's side in CSS pixels, its ring included; the stylesheet gives `.asi-book-token-art` the same. */
const SIDE = 80;

const percent = (fraction: number): string => `${fraction * 100}%`;

/** A screen's pixels a token's picture is drawn for at most: more would hold more for each of a book's tokens than shows. */
const MOST_RATIO = 2;

/** The ring `TokenRingPicture` read for the tokens under it. */
const RingOfTokens = createContext<TokenRing | null>(null);

/** The token's picture, held for it by the book (`TokenPictures`), at `side` device pixels across. */
function useTokenPicture(token: DraftToken, side: number): PageBitmap | null {
  const pictures = useBookSession().tokenPictures;
  const crop = `${token.crop.page}|${token.crop.rect.join(',')}${cutKey(token.crop.cut)}`;
  // `crop` stands for the token's square and how its figure is cut out of it.
  useEffect(() => pictures.want(token, side), [pictures, token.id, crop, side]);
  const picture = useSyncExternalStore(pictures.subscribe, () => pictures.picture(token.id));
  return useMemo(() => (picture ? { width: picture.width, height: picture.height, bitmap: picture, rgba: null } : null), [picture]);
}

/** Atlas's ring where it hands its picture. */
function useFramedRing(): TokenRing | null {
  const ring = useContext(RingOfTokens);
  return ring?.picture ? ring : null;
}

/** A token's ring and the paper in its opening, with what is drawn on it: nothing for a token still to come. */
export function TokenArt({ box, children }: { readonly box?: React.Ref<HTMLDivElement>; readonly children?: React.ReactNode }): React.JSX.Element {
  const framed = useFramedRing();
  const art = artInToken(framed);
  return (
    <div ref={box} className="asi-book-token-art">
      <div className="asi-book-token-art__picture" style={{ left: percent(art.left), top: percent(art.top), width: percent(art.side), height: percent(art.side) }}>{children}</div>
      {framed && <div className="asi-book-token-art__ring" aria-hidden="true" />}
    </div>
  );
}

/**
 * A token's square of a page as the token Atlas makes of it: its art, or its figure on a calm paper, round in the opening of Atlas's own ring, where
 * Atlas hands its ring's picture (`--asi-token-ring`, which `TokenRingPicture` sets once for all tokens under it), else
 * round and alone. Drawn under `TokenRingPicture`, which reads the ring.
 */
export const CropToken = React.memo(function CropToken({ token, label, children }: { readonly token: DraftToken; readonly label: string; /** Drawn over its picture. */ readonly children?: React.ReactNode }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const art = artInToken(useFramedRing());
  const ratio = Math.min(MOST_RATIO, box.current?.win.devicePixelRatio ?? window.devicePixelRatio ?? 1);
  const bitmap = useTokenPicture(token, Math.ceil(SIDE * art.side * ratio));
  return <TokenArt box={box}><BitmapCanvas bitmap={bitmap} className="asi-book-token-art__canvas asi-region__canvas" label={label} clear />{children}</TokenArt>;
});

/** The height of the picture at `url` over its width, once it has loaded; 1 until then and without a picture. */
function useHeightOverWidth(url: string | undefined): number {
  const [measured, setMeasured] = useState<{ readonly url: string; readonly shape: number } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    const image = new Image();
    let live = true;
    image.onload = () => {
      if (live && image.naturalWidth > 0 && image.naturalHeight > 0) setMeasured({ url, shape: image.naturalHeight / image.naturalWidth });
    };
    image.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  return measured && measured.url === url ? measured.shape : 1;
}

/**
 * Reads Atlas's token ring for every token drawn under it, and sets its picture and the picture's height over its width
 * (`--asi-token-ring-shape`) once, not on each token: the picture is a data URL of some hundred kilobytes, which the
 * browser reads again wherever it is written. Atlas's default ring can change at any time: the tokens show the ring
 * read at this element's last render.
 */
export function TokenRingPicture({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>): React.JSX.Element {
  const ring = useTokenRing();
  const picture = ring?.picture;
  const shape = useHeightOverWidth(picture);
  const style = useMemo(() => (picture ? ({ '--asi-token-ring': `url("${picture}")`, '--asi-token-ring-shape': String(shape) } as React.CSSProperties) : undefined), [picture, shape]);
  return (
    <RingOfTokens.Provider value={ring}>
      <div className={className} style={style} {...rest}>{children}</div>
    </RingOfTokens.Provider>
  );
}
