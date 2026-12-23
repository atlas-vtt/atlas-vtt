import React from 'react';
import type { App } from 'obsidian';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { LookFigure } from './LookFigure';
import { useCardFigure } from './PreviewRing';

/**
 * A creator card's token drawn as its look lays it out: the art where zoom and drag put it, faint
 * where the opening cuts it off, the ring, the background and the art over the ring. Lane 3's
 * `TokenPortrait` may take its place; it needs the look and the art only.
 */
export function CardFigure({ app, preview, size }: { app: App; preview: TokenPreview; size: { width: number; height: number } }): React.JSX.Element | null {
  const { look, art } = useCardFigure(app, preview, size);
  if (!art) return null;
  return (
    <div className="atlas-token-card__look">
      <LookFigure look={look} art={art} ghost />
    </div>
  );
}
