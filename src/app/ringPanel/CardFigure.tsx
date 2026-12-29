import React, { useState } from 'react';
import type { App } from 'obsidian';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import { useCardDepthLean } from './cardDepthLean';
import { useCardFigure } from './creatorCards';

/**
 * A creator card's token as its portrait draws it, in the token's own square: the art where zoom and drag put it,
 * faint where the opening cuts it off, the ring, the background, the art over the ring and the effects.
 */
export function CardFigure({ app, preview, size, lean = false }: { app: App; preview: TokenPreview; size: { width: number; height: number }; lean?: boolean }): React.JSX.Element | null {
  const { look, art } = useCardFigure(app, preview, size);
  const [portrait, setPortrait] = useState<HTMLDivElement | null>(null);
  const deep = look.shown.depth;
  useCardDepthLean(portrait, deep && lean);
  if (!art) return null;
  return <TokenPortrait ref={deep ? setPortrait : undefined} className="atlas-token-card__look" src={art} look={look} alt="" fit="token" ghost moving depth />;
}
