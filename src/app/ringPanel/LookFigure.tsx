import React from 'react';
import { layOutLook, type LaidPart, type LookBox } from '../tokenLooks/lookLayout';
import { pictureAddress } from './pictureAddress';
import type { PictureRef, ShownBackground, ShownLook } from '../tokenLooks/shownLook';
import './look-figure.scss';

/** The token's art as the figure loads it: an address and the picture's size, which a whole picture's proportions follow. */
export interface FigureArt {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

interface LookFigureProps {
  look: ShownLook;
  art: FigureArt | null;
  /** Shrinks the token so all it draws (wings, art over the top) fits the figure's box, as a tile shows it. */
  fit?: boolean;
  /** Draws the whole art faintly behind, unclipped: what a drag brings into view on a card. */
  ghost?: boolean;
  className?: string;
}

/** A footprint as the canvas lays a 70 px token out; the figure is drawn in fractions of its outer diameter. */
const FOOTPRINT = { diameter: 70, inset: 4 };

const url = pictureAddress;

const css = (value: string): string => `url("${value.replace(/"/g, '\\"')}")`;

function backgroundFill(background: ShownBackground): React.CSSProperties {
  if (background.kind === 'colour') return { background: background.colour };
  if (background.kind === 'gradient') return { background: `radial-gradient(circle at 40% 30%, ${background.colours[0]}, ${background.colours[1]})` };
  const picture = url(background.picture);
  return picture ? { backgroundImage: css(picture), backgroundSize: 'cover', backgroundPosition: 'center' } : {};
}

/**
 * The look of one token drawn with HTML and CSS from `layOutLook`, as the canvas lays it out: the
 * creator's cards, the ring panel's tiles and the ring buttons. Its box is the token's outer edge
 * (a ring of span 1); what reaches past it overflows unless `fit` shrinks the whole.
 */
export function LookFigure({ look, art, fit = false, ghost = false, className }: LookFigureProps): React.JSX.Element {
  const layout = layOutLook(look, FOOTPRINT, art ?? { width: 1, height: 1 });
  const unit = layout.tokenDiameter;
  const place = (box: LookBox): React.CSSProperties => ({
    left: `${50 + (box.x / unit) * 100}%`,
    top: `${50 + (box.y / unit) * 100}%`,
    width: `${(box.width / unit) * 100}%`,
    height: `${(box.height / unit) * 100}%`,
  });
  const within = (inner: LookBox, outer: LookBox): React.CSSProperties => ({
    left: `${((inner.x - outer.x) / outer.width) * 100}%`,
    top: `${((inner.y - outer.y) / outer.height) * 100}%`,
    width: `${(inner.width / outer.width) * 100}%`,
    height: `${(inner.height / outer.height) * 100}%`,
  });
  const shape = url(look.ring?.shape ?? null);
  const artPart = layout.parts.find((part): part is Extract<LaidPart, { part: 'art' }> => part.part === 'art');
  const bounds = layout.bounds;
  const scale = fit ? Math.min(1, unit / Math.max(bounds.width, bounds.height, 1)) : 1;
  const shift = fit ? { x: -(bounds.x + bounds.width / 2) / unit, y: -(bounds.y + bounds.height / 2) / unit } : { x: 0, y: 0 };

  const drawPart = (part: LaidPart, index: number): React.ReactNode => {
    const key = `${part.part}-${index}`;
    switch (part.part) {
      case 'background': {
        if (!look.background) return null;
        const box = part.clip && 'box' in part.clip ? part.clip.box : part.box;
        const masked = part.clip && 'box' in part.clip && shape ? { maskImage: css(shape), WebkitMaskImage: css(shape) } : null;
        return <div key={key} className={`atlas-look-figure__background${masked ? '' : ' atlas-look-figure__disc'}`} style={{ ...place(box), ...backgroundFill(look.background), ...masked }} />;
      }
      case 'art': {
        if (!art) return null;
        const picture = <img className="atlas-look-figure__picture" src={art.url} alt="" draggable={false} decoding="async" />;
        if (part.clip === null) return <div key={key} className="atlas-look-figure__part" style={place(part.box)}>{picture}</div>;
        const clipBox: LookBox = 'radius' in part.clip
          ? { x: -part.clip.radius, y: -part.clip.radius, width: part.clip.radius * 2, height: part.clip.radius * 2 }
          : part.clip.box;
        const masked = 'box' in part.clip && shape ? { maskImage: css(shape), WebkitMaskImage: css(shape) } : null;
        return (
          <div key={key} className={`atlas-look-figure__clip${masked ? '' : ' atlas-look-figure__disc'}`} style={{ ...place(clipBox), ...masked }}>
            <div className="atlas-look-figure__part" style={within(part.box, clipBox)}>{picture}</div>
          </div>
        );
      }
      case 'ring': {
        const ring = look.ring;
        const picture = url(ring?.picture ?? null);
        if (!ring || !picture) return null;
        const tinted = ring.recolours && look.colour !== null;
        return <div key={key} className={`atlas-look-figure__ring${tinted ? ' atlas-look-figure__ring--tinted' : ''}`} style={{ ...place(part.box), '--atlas-look-ring': css(picture), ...(tinted && { '--atlas-look-colour': look.colour }) } as React.CSSProperties} />;
      }
      case 'over': {
        if (!art) return null;
        const mask = look.over?.kind === 'mask' ? url(look.over.mask) : null;
        const below = Math.max(0, part.box.height + part.box.y) / part.box.height;
        const cut: React.CSSProperties = mask ? { maskImage: css(mask), WebkitMaskImage: css(mask) } : { clipPath: `inset(0 0 ${below * 100}% 0)` };
        return <img key={key} className="atlas-look-figure__part atlas-look-figure__picture" src={art.url} alt="" draggable={false} style={{ ...place(part.box), ...cut }} />;
      }
      case 'effect': {
        const effect = look.effects[part.index];
        const picture = url(effect?.picture ?? null);
        return picture ? <img key={key} className="atlas-look-figure__part atlas-look-figure__picture" src={picture} alt="" draggable={false} style={place(part.box)} /> : null;
      }
    }
  };

  return (
    <div className={`atlas-look-figure${className ? ` ${className}` : ''}`} aria-hidden>
      <div className="atlas-look-figure__stage" style={{ transform: `scale(${scale}) translate(${shift.x * 100}%, ${shift.y * 100}%)` }}>
        {ghost && art && artPart && <div className="atlas-look-figure__part atlas-look-figure__ghost" style={place(artPart.box)}><img className="atlas-look-figure__picture" src={art.url} alt="" draggable={false} /></div>}
        {layout.parts.map(drawPart)}
      </div>
    </div>
  );
}
