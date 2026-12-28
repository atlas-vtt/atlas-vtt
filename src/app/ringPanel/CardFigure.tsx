import React from 'react';
import type { App } from 'obsidian';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { TokenPortrait } from '../packages/components/shared/TokenPortrait';
import { useCardFigure } from './creatorCards';

/**
 * A creator card's token as its portrait draws it, in the token's own square: the art where zoom and drag put it,
 * faint where the opening cuts it off, the ring, the background, the art over the ring and the effects.
 */
export function CardFigure({ app, preview, size }: { app: App; preview: TokenPreview; size: { width: number; height: number } }): React.JSX.Element | null {
  const { look, art } = useCardFigure(app, preview, size);
  if (!art) return null;
  return <TokenPortrait className="atlas-token-card__look" src={art} look={look} alt="" fit="token" ghost moving />;
}
