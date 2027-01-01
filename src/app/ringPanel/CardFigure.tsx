import React, { useMemo, useState } from 'react';
import type { App } from 'obsidian';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import type { PortraitLook } from '../tokenLooks/portraitLayout';
import { useCardDepthLean } from './cardDepthLean';
import { useCardFigure } from './creatorCards';
import { useSharpArt } from './sharpArt';

/**
 * A creator card's token as its portrait draws it, in the token's own square: the art where zoom and drag put it,
 * faint where the opening cuts it off, the ring, the background, the art over the ring and the effects. `sharp`: shown
 * large, with an upload's art as the token will keep it in place of the card's small copy.
 */
export function CardFigure({ app, preview, size, lean = false, sharp = false }: { app: App; preview: TokenPreview; size: { width: number; height: number }; lean?: boolean; sharp?: boolean }): React.JSX.Element | null {
  const { look, art } = useCardFigure(app, preview, size);
  const [portrait, setPortrait] = useState<HTMLDivElement | null>(null);
  const deep = look.shown.depth;
  useCardDepthLean(portrait, deep && lean);
  const fine = useSharpArt(sharp ? preview.file : null);
  const shown = useMemo((): PortraitLook => (fine ? { ...look, pictureUrl: (ref) => { const url = look.pictureUrl(ref); return url === art ? fine : url; } } : look), [look, art, fine]);
  if (!art) return null;
  return <TokenPortrait ref={deep ? setPortrait : undefined} className="atlas-token-card__look" src={fine ?? art} look={shown} alt="" fit="token" ghost moving depth />;
}
