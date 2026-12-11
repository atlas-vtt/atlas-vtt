import React from 'react';
import { RevealImage } from '../primitives/RevealImage';
import { Skeleton } from '../primitives/Skeleton';
import './token-portrait.scss';

/** One picture of a look, as the map draws it on the token (`TokenLayer`). */
export interface PortraitLayer {
  readonly image: string;
  readonly span: number;
  readonly of?: 'ring' | 'art' | undefined;
  readonly tint?: boolean | undefined;
}

/** What other plugins draw on a token (`AtlasApi.tokens.addLook`), handed to its portrait by whoever shows it. */
export interface PortraitLook {
  readonly over: readonly PortraitLayer[];
  readonly under: readonly PortraitLayer[];
  readonly hideRing: boolean;
  readonly artShare: number | null;
}

/** The share of the portrait framed art fills inside Atlas' ring (`.atlas-token-image-wrapper`): the canvas' 70 in 78, rounded. */
const FRAMED_ART_SHARE = 0.9;

/** How much of the portrait's width the art fills: the portrait is as wide as the token's ring. */
export function portraitArtShare(look: PortraitLook | undefined, framed: boolean): number {
  if (!framed) return 1;
  return look?.artShare ?? FRAMED_ART_SHARE;
}

/** A layer's width in percent of the portrait. */
export function portraitLayerWidth(layer: PortraitLayer, look: PortraitLook | undefined, framed: boolean): number {
  return layer.span * (layer.of === 'art' ? portraitArtShare(look, framed) : 1) * 100;
}

/** `image` as a CSS `url()`. */
export function cssUrl(image: string): string {
  return `url("${image.replace(/["\\\n]/g, (char) => `\\${char === '\n' ? 'a ' : char}`)}")`;
}

interface TokenPortraitProps {
  /** The art; ignored while `pending`. */
  src: string;
  showRing?: boolean | undefined;
  alt: string;
  /** Tints the ring like the canvas does; untinted (white) when omitted. */
  ringColor?: string | undefined;
  className?: string | undefined;
  style?: React.CSSProperties | undefined;
  /** Defer loading until the portrait nears the viewport, for long lists. */
  lazy?: boolean | undefined;
  /** Holds the art's place with a placeholder until it can be painted, then fades it in. */
  reveal?: boolean | undefined;
  /** The art is not there yet: the frame shows its placeholder alone. */
  pending?: boolean | undefined;
  /** What other plugins draw on the token; without it the portrait is Atlas' own. */
  look?: PortraitLook | undefined;
}

function Layers({ layers, look, framed, ringColor, place }: { layers: readonly PortraitLayer[]; look: PortraitLook; framed: boolean; ringColor: string | undefined; place: 'over' | 'under' }): React.JSX.Element | null {
  if (layers.length === 0) return null;
  return (
    <div className={`atlas-token-look atlas-token-look--${place}`} aria-hidden="true">
      {layers.map((layer, index) => {
        const width = `${portraitLayerWidth(layer, look, framed)}%`;
        if (!layer.tint) return <img key={index} className="atlas-token-look__layer" src={layer.image} alt="" draggable={false} style={{ width }} />;
        const mask = cssUrl(layer.image);
        const style = { width, maskImage: mask, WebkitMaskImage: mask, ...(ringColor ? { '--atlas-token-ring-color': ringColor } : {}) } as React.CSSProperties;
        return (
          <span key={index} className="atlas-token-look__layer atlas-token-look__layer--tinted" style={style}>
            <img src={layer.image} alt="" draggable={false} />
          </span>
        );
      })}
    </div>
  );
}

function Art({ src, alt, lazy, reveal, pending }: Pick<TokenPortraitProps, 'src' | 'alt' | 'lazy' | 'reveal' | 'pending'>): React.JSX.Element {
  if (pending) return <Skeleton className="atlas-image-placeholder" live />;
  if (reveal) return <RevealImage src={src} alt={alt} lazy={lazy} />;
  return <img src={src} alt={alt} draggable={false} decoding="async" loading={lazy ? 'lazy' : undefined} />;
}

/** Circular token art framed by the same ring image the canvas draws, wearing what other plugins draw on the token (`look`). */
export function TokenPortrait({ src, alt, ringColor, showRing = true, className, style, lazy, reveal, pending, look }: TokenPortraitProps): React.JSX.Element {
  // A plugin's own ring stands in for Atlas', which stays in the tree unseen: a statblock drawn for a device
  // (`drawnTree`) carries no plugin's pictures and no style it does not know, so there Atlas' ring shows again.
  const ringStyle = { ...(ringColor ? { '--atlas-token-ring-color': ringColor } : {}), ...(look?.hideRing ? { display: 'none' } : {}) } as React.CSSProperties;
  // A plugin's own ring leaves the art more or less room than Atlas' does.
  const artStyle = showRing && look && look.artShare !== null ? { inset: `${(1 - look.artShare) * 50}%` } : undefined;

  return (
    <div className={`atlas-token-portrait ${showRing ? '' : 'atlas-token-portrait--unframed'} ${className ?? ''}`} style={style}>
      {look && <Layers layers={look.under} look={look} framed={showRing} ringColor={ringColor} place="under" />}
      <div className="atlas-token-image-wrapper" style={artStyle}>
        <Art src={src} alt={alt} lazy={lazy} reveal={reveal} pending={pending} />
      </div>
      {showRing && <div className="atlas-token-ring" style={ringStyle} />}
      {look && <Layers layers={look.over} look={look} framed={showRing} ringColor={ringColor} place="over" />}
    </div>
  );
}
