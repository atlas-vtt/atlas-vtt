import React from 'react';
import { drawPortrait, type PortraitEffect, type PortraitFit, type PortraitLook } from '../../../tokenLooks/portraitLayout';
import { RevealImage } from '../primitives/RevealImage';
import { Skeleton } from '../primitives/Skeleton';
import { MovingPicture } from './MovingPicture';
import { useMovingLook } from './movingLook';
import './token-portrait.scss';
import './token-portrait-look.scss';

export interface TokenPortraitProps {
  /** The art; ignored while `pending`. Null shows the token without art: its ring, background and effects alone. */
  src: string | null;
  /** What the token wears, as the map draws it: its ring in its colour or none, background, whole art, effects. */
  look: PortraitLook;
  alt: string;
  /** The whole silhouette in the box (the default), closer with its wings cut off, or its own square with all past it overflowing. */
  fit?: PortraitFit | undefined;
  /** Draws the whole art faintly behind, unclipped: what a drag brings into view on a card. */
  ghost?: boolean | undefined;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  /** Defer loading until the portrait nears the viewport, for long lists. */
  lazy?: boolean | undefined;
  /** Rings and effects that move do, where one is chosen; in lists they show their stills. */
  moving?: boolean | undefined;
  /** Holds the art's place with a placeholder until it can be painted, then fades it in. */
  reveal?: boolean | undefined;
  /** The art is not there yet: the frame shows its placeholder alone. */
  pending?: boolean | undefined;
  /** Shown in the frame in place of revealed art that could not be loaded. */
  fallback?: React.ReactNode;
}

function Art({ src, alt, lazy, reveal, pending, fallback }: Pick<TokenPortraitProps, 'alt' | 'lazy' | 'reveal' | 'pending' | 'fallback'> & { src: string }): React.JSX.Element {
  if (pending) return <Skeleton className="atlas-image-placeholder" live />;
  if (reveal) return <RevealImage src={src} alt={alt} lazy={lazy} fallback={fallback} />;
  return <img src={src} alt={alt} draggable={false} decoding="async" loading={lazy ? 'lazy' : undefined} />;
}

/** A part of a look that lies as a still and moves over it once its video, if it has one, shows its first frame. */
function MovingLayer({ className, style, video, colour }: { className: string; style: React.CSSProperties | undefined; video: string | null; colour: string | null }): React.JSX.Element {
  const [shown, setShown] = React.useState<string | null>(null);
  return (
    <div className={video !== null && shown === video ? `${className} atlas-token-portrait__still-gone` : className} style={style}>
      {video !== null && <MovingPicture key={video} video={video} colour={colour} onShown={() => setShown(video)} />}
    </div>
  );
}

const effectLayer = (effect: PortraitEffect, videos: readonly (string | null)[]): React.JSX.Element => (
  <MovingLayer key={effect.index} className={`atlas-token-portrait__effect atlas-token-portrait__effect--${effect.behind ? 'behind' : 'front'}`} style={effect.style} video={videos[effect.index] ?? null} colour={effect.tint} />
);

/** Token art as the map draws it (`drawPortrait`): in its ring, on its background, its wings within the box. No canvas. */
export function TokenPortrait({ src, look, alt, fit, ghost = false, className, style, lazy, reveal, pending, fallback, moving = false }: TokenPortraitProps): React.JSX.Element {
  const moved = useMovingLook(look, moving);
  const drawing = React.useMemo(() => drawPortrait(moved.look, src, fit, ghost), [moved.look, src, fit, ghost]);
  const classes = ['atlas-token-portrait', drawing.framed ? '' : 'atlas-token-portrait--unframed', ...drawing.classes, className ?? ''];
  const ringStyle = drawing.ringColour === null ? undefined : ({ '--atlas-token-ring-color': drawing.ringColour } as React.CSSProperties);

  return (
    <div className={classes.filter(Boolean).join(' ')} style={{ ...drawing.style, ...style }}>
      {drawing.ghost && <div className="atlas-token-portrait__ghost" style={drawing.ghost} />}
      {drawing.effects.filter((effect) => effect.behind).map((effect) => effectLayer(effect, moved.effectVideos))}
      {(src !== null || pending || drawing.wholeArt) && (
        <div className="atlas-token-image-wrapper">
          {(src !== null || pending) && <Art src={src ?? ''} alt={alt} lazy={lazy} reveal={reveal} pending={pending} fallback={fallback} />}
        </div>
      )}
      {drawing.framed && <MovingLayer className="atlas-token-ring" style={ringStyle} video={moved.ringVideo} colour={drawing.ringColour} />}
      {drawing.effects.filter((effect) => !effect.behind).map((effect) => effectLayer(effect, moved.effectVideos))}
    </div>
  );
}
