import React from 'react';
import { drawPortrait, type PortraitFit, type PortraitLook } from '../../../tokenLooks/portraitLayout';
import { RevealImage } from '../primitives/RevealImage';
import { Skeleton } from '../primitives/Skeleton';
import './token-portrait.scss';
import './token-portrait-look.scss';

export interface TokenPortraitProps {
  /** The art; ignored while `pending`. */
  src: string;
  /** What the token wears, as the map draws it: its ring in its colour or none, background, whole art. */
  look: PortraitLook;
  alt: string;
  /** The whole silhouette in the box (the default), or closer, its wings cut off, for faces too small beside them. */
  fit?: PortraitFit | undefined;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  /** Defer loading until the portrait nears the viewport, for long lists. */
  lazy?: boolean | undefined;
  /** Holds the art's place with a placeholder until it can be painted, then fades it in. */
  reveal?: boolean | undefined;
  /** The art is not there yet: the frame shows its placeholder alone. */
  pending?: boolean | undefined;
  /** Shown in the frame in place of revealed art that could not be loaded. */
  fallback?: React.ReactNode;
}

function Art({ src, alt, lazy, reveal, pending, fallback }: Pick<TokenPortraitProps, 'src' | 'alt' | 'lazy' | 'reveal' | 'pending' | 'fallback'>): React.JSX.Element {
  if (pending) return <Skeleton className="atlas-image-placeholder" live />;
  if (reveal) return <RevealImage src={src} alt={alt} lazy={lazy} fallback={fallback} />;
  return <img src={src} alt={alt} draggable={false} decoding="async" loading={lazy ? 'lazy' : undefined} />;
}

/** Token art as the map draws it (`drawPortrait`): in its ring, on its background, its wings within the box. No canvas. */
export function TokenPortrait({ src, look, alt, fit, className, style, lazy, reveal, pending, fallback }: TokenPortraitProps): React.JSX.Element {
  const drawing = React.useMemo(() => drawPortrait(look, src, fit), [look, src, fit]);
  const classes = ['atlas-token-portrait', drawing.framed ? '' : 'atlas-token-portrait--unframed', ...drawing.classes, className ?? ''];
  const ringStyle = drawing.ringColour === null ? undefined : ({ '--atlas-token-ring-color': drawing.ringColour } as React.CSSProperties);

  return (
    <div className={classes.filter(Boolean).join(' ')} style={{ ...drawing.style, ...style }}>
      <div className="atlas-token-image-wrapper">
        <Art src={src} alt={alt} lazy={lazy} reveal={reveal} pending={pending} fallback={fallback} />
      </div>
      {drawing.framed && <div className="atlas-token-ring" style={ringStyle} />}
    </div>
  );
}
