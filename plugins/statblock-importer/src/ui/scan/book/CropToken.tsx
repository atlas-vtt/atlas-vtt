import React, { useMemo, useRef } from 'react';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { artInToken } from '../../../scanJob/book/ringCrop';
import { BitmapCanvas } from '../../common/BitmapCanvas';
import { useAtlas } from '../../panel/PanelContext';
import { renderScale, useScanRender } from '../../read/useScanRender';

/** The whole token's side in CSS pixels, its ring included; the stylesheet gives `.asi-book-token-art` the same. */
const SIDE = 80;

const percent = (fraction: number): string => `${fraction * 100}%`;

/**
 * A square of a page as the token Atlas makes of it: its art round in the opening of Atlas's own ring, where Atlas
 * hands its ring's picture (`--asi-token-ring`, which `TokenRingPicture` sets once for all tokens under it), else round
 * and alone.
 */
export const CropToken = React.memo(function CropToken({ crop, label, deferMs = 0 }: { crop: Crop; label: string; deferMs?: number }): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null);
  const ring = useAtlas()?.tokens?.ring ?? null;
  const framed = ring?.picture ? ring : null;
  const art = artInToken(framed);
  const ratio = box.current?.win.devicePixelRatio ?? window.devicePixelRatio ?? 1;
  const bitmap = useScanRender(crop.page, crop.rect, renderScale(SIDE * art.side, crop.rect[2] - crop.rect[0], ratio), deferMs);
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
