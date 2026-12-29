import { FLOOR, RELIEF } from '../pixi/token-renderer/look/depth/depthShader';
import { erasureMask } from './erasureMask';
import { layOutLook, type LookBox } from './lookLayout';
import { isFullTurn, SOFT_END } from './overArc';
import { PORTRAIT_FOOTPRINT, portraitWindow, type PortraitFit, type PortraitLook } from './portraitLayout';

const SQUARE = { width: 1, height: 1 } as const;
/** Padding around the overflowing art box (in token diameters) so leaning art is never clipped by its radial cut's box. */
const OVER_PAD = 0.2;
/** Where the radial cut on the fixed ring-anchored stage rises from transparent to full, by the opening's radius. */
const OVER_IN = { none: 0.85, full: 0.92 } as const;

/**
 * Layer heights in token radii. A card moves its art as one plate, so that lies at about the middle of the heights the
 * map bends it over (`RELIEF`); at the highest the whole figure would slide off its background. Cropped framed art sits lower so a 1:1 full-bleed crop never pulls its straight edge inside a slim ring's opening.
 */
export const DEPTH_HEIGHTS = {
  back: FLOOR,
  over: 0.17,
  cropped: 0.06,
  unframed: 0.17,
} as const;

/** The lean the map's shader gives a token as far off its view's middle, for a pointer offset in unit-disc coordinates. */
export function depthLean(nx: number, ny: number): { x: number; y: number; magnitude: number } {
  const distance = Math.hypot(nx, ny);
  const scale = distance > 1 ? 1 / distance : 1;
  const magnitude = Math.min(distance, 1);
  const gain = RELIEF.see / Math.hypot(1, (RELIEF.see * magnitude) / RELIEF.most);
  return { x: nx * scale * gain, y: ny * scale * gain, magnitude };
}

export interface PortraitDepthOver {
  readonly stageInset: string;
  readonly artInset: string;
  readonly radialMask: string | null;
  readonly artMask: string | null;
  readonly inRingInset: string;
  readonly image: string;
  readonly size: string;
}

export interface PortraitDepthDrawing {
  readonly classes: readonly string[];
  readonly style: Readonly<Record<string, string>>;
  readonly hasBack: boolean;
  readonly over: PortraitDepthOver | null;
}

const number = (value: number): string => String(Math.round(value * 10000) / 10000);
const percent = (value: number): string => `${number(value * 100)}%`;
const cssUrl = (url: string): string => `url("${url.replace(/["\\\n]/g, (char) => `\\${char === '\n' ? 'a ' : char}`)}")`;

function inset(box: LookBox, frame: LookBox): string {
  const top = (box.y - frame.y) / frame.height;
  const left = (box.x - frame.x) / frame.width;
  const bottom = (frame.y + frame.height - box.y - box.height) / frame.height;
  const right = (frame.x + frame.width - box.x - box.width) / frame.width;
  return [top, right, bottom, left].map(percent).join(' ');
}

/**
 * Extra layout geometry for a portrait drawn with CSS depth: splits the overflow cut into a ring-anchored radial mask
 * (fixed to the ring so leaning never exposes a seam) and an art-anchored slice/erasure mask (moving with the art),
 * plus layer shifts scaled to the portrait's view.
 */
export function drawPortraitDepth(
  { shown, pictureUrl }: PortraitLook,
  art: string | null,
  fit: PortraitFit = 'silhouette',
): PortraitDepthDrawing | null {
  if (!shown.depth) return null;
  const layout = layOutLook(shown, PORTRAIT_FOOTPRINT, SQUARE);
  const { view } = portraitWindow(layout.parts, fit);
  const { ring, background } = shown;
  const radiusCqi = 50 / view.width;

  const wholeArt = shown.art.picture ? pictureUrl(shown.art.picture) : null;
  const shownArt = wholeArt ?? art;
  const fitted = shown.art.picture !== null || ring === null ? 'contain' : 'cover';

  const backPart = layout.parts.find((part) => part.part === 'background');
  const hasBack = Boolean(backPart && background && (background.kind !== 'picture' || pictureUrl(background.picture) !== null));

  const ringPart = layout.parts.find((part) => part.part === 'ring');
  const overPart = layout.parts.find((part) => part.part === 'over');
  let rimShade: string | null = null;
  if (hasBack && backPart && ringPart && ring && !ring.shape) {
    const half = ringPart.box.width / 2;
    const rimX = ringPart.box.x + half * (1 + ring.opening.x);
    const rimY = ringPart.box.y + ringPart.box.height / 2 + half * ring.opening.y;
    const rimR = half * ring.opening.radius;
    // Matches `depthShader.ts` rim shade on the background: shifted by `vFall * 0.09` radii (`+0.027, +0.036` diameters),
    // ramping smoothly from `0.86` to `1.14` of the opening's radius.
    const lightX = rimX + 0.027;
    const lightY = rimY + 0.036;
    const outer = rimR * 1.14;
    const centre = `${percent((lightX - backPart.box.x) / backPart.box.width)} ${percent((lightY - backPart.box.y) / backPart.box.height)}`;
    rimShade = `radial-gradient(${percent(outer / backPart.box.width)} ${percent(outer / backPart.box.height)} at ${centre}, transparent ${percent(0.86 / 1.14)}, rgb(26 14 5 / 0.34))`;
  }
  let over: PortraitDepthOver | null = null;

  if (overPart && ringPart && ring && shownArt !== null) {
    const paintedMask = shown.over?.kind === 'mask' ? pictureUrl(shown.over.mask) : null;
    if (shown.over?.kind !== 'mask' || paintedMask !== null) {
      const box = overPart.box;
      const stage: LookBox = {
        x: box.x - OVER_PAD,
        y: box.y - OVER_PAD,
        width: box.width + OVER_PAD * 2,
        height: box.height + OVER_PAD * 2,
      };
      let radialMask: string | null = null;
      let artMask: string | null = null;
      if (overPart.cut === 'mask') {
        artMask = paintedMask === null ? null : cssUrl(paintedMask);
      } else {
        const half = ringPart.box.width / 2;
        const rimX = ringPart.box.x + half * (1 + ring.opening.x);
        const rimY = ringPart.box.y + ringPart.box.height / 2 + half * ring.opening.y;
        const rimR = half * ring.opening.radius;
        const none = rimR * OVER_IN.none;
        const full = rimR * OVER_IN.full;
        const radialCentre = `${percent((rimX - stage.x) / stage.width)} ${percent((rimY - stage.y) / stage.height)}`;
        radialMask = `radial-gradient(${percent(full / stage.width)} ${percent(full / stage.height)} at ${radialCentre}, transparent ${percent(none / full)}, black)`;

        const { arc } = overPart.cut;
        const parts: string[] = [];
        if (!isFullTurn(arc)) {
          const artCentre = `${percent(-box.x / box.width)} ${percent(-box.y / box.height)}`;
          const deg = (value: number): string => `${number(value)}deg`;
          parts.push(`conic-gradient(from ${deg(arc.at - arc.width / 2)} at ${artCentre}, transparent, black ${deg(SOFT_END)} ${deg(arc.width - SOFT_END)}, transparent ${deg(arc.width)})`);
        }
        if (arc.erasures?.length) parts.push(cssUrl(erasureMask(arc.erasures)));
        artMask = parts.length > 0 ? parts.join(', ') : null;
      }
      over = {
        stageInset: inset(stage, view),
        artInset: inset(box, stage),
        radialMask,
        artMask,
        inRingInset: inset(box, ringPart.box),
        image: cssUrl(shownArt),
        size: fitted,
      };
    }
  }

  const backHeight = ring ? DEPTH_HEIGHTS.back : 0;
  const artHeight = !ring ? DEPTH_HEIGHTS.unframed : over ? DEPTH_HEIGHTS.over : DEPTH_HEIGHTS.cropped;
  const style: Record<string, string> = {
    '--atlas-depth-back-shift': `${number(backHeight * radiusCqi)}cqi`,
    // Larger by as much as it moves at most, so its edge never comes away from the ring's.
    ...(backPart && { '--atlas-depth-overscan': number((Math.abs(backHeight) * RELIEF.see) / Math.min(backPart.box.width, backPart.box.height)) }),
    '--atlas-depth-art-shift': `${number(artHeight * radiusCqi)}cqi`,
    // A picture (a vellum) mostly has the art's shadow painted on it already.
    '--atlas-depth-shade': !ring ? '0.32' : background?.kind === 'picture' ? '0.12' : '0.24',
    ...(rimShade !== null && { '--atlas-depth-rim-shade': rimShade }),
  };
  return { classes: ['atlas-token-portrait--depth'], style, hasBack, over };
}
