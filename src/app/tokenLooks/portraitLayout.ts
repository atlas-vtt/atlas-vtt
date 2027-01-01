import { erasureMask } from './erasureMask';
import { IRON_RING_ID } from './builtInRings';
import { boxOf, layOutLook, type LaidPart, type LookBox, type LookClip } from './lookLayout';
import { arcShades, isFullTurn, SOFT_END, type ArcCut } from './overArc';
import type { PictureRef, ShownBackground, ShownLook } from './shownLook';

/** A token's look as a portrait draws it: what it shows, and where its pictures load from. */
export interface PortraitLook {
  readonly shown: ShownLook;
  readonly pictureUrl: (picture: PictureRef) => string | null;
}

/**
 * A silhouette fits everything, but art over the ring only as far as a ring's tile does: it can reach three tokens out,
 * and would leave the token itself a dot. An asset card fits the same parts except the art over the ring, which can use
 * the card's padding. Close portraits cut off wings past `CLOSE_SPAN` token diameters. The token editor shows
 * the token's own square with everything past it overflowing. A tile of a ring stands around the ring's middle, whichever
 * way the art comes over it, with some room for that art (`RING_ROOM`).
 */
export type PortraitFit = 'silhouette' | 'card' | 'close' | 'token' | 'ring';

/** The most a close portrait shows: the band of a ring of up to 1.5 token diameters, its wings cut off. */
const CLOSE_SPAN = 1.5;
/** How much wider than its ring a ring's tile, or a silhouette, shows at most, for art that comes over it; what reaches further fades out beside it. */
const RING_ROOM = 1.4;

/**
 * What a portrait's elements carry besides those of a portrait of Atlas's iron ring (`token-portrait.scss`): classes
 * and custom properties, which a statblock drawn for a device leaves out (`drawnTree`), so a device shows the iron
 * ring or none in the ring's colour as before, and is sent no picture of the look.
 */
export interface PortraitDrawing {
  /** A ring is worn: without one the portrait is `--unframed`. */
  readonly framed: boolean;
  readonly classes: readonly string[];
  /** Custom properties on the portrait, read by its parts. */
  readonly style: Readonly<Record<string, string>>;
  /** The ring's colour, where it dyes the ring. */
  readonly ringColour: string | null;
  /** The look draws a whole picture of its own in place of the portrait's art. */
  readonly wholeArt: boolean;
  /** The whole art, unclipped, for a layer drawn faintly behind the token (`ghost`); null where none was asked for. */
  readonly ghost: Readonly<Record<string, string>> | null;
  /** The look's effects as layers, each its custom properties, behind ones first. */
  readonly effects: readonly PortraitEffect[];
}

/** An effect a portrait draws as a layer of its own, behind the token or in front of all of it. */
export interface PortraitEffect {
  /** Its place among the look's effects. */
  readonly index: number;
  /** Dyes it in the token's colour; null for its own. */
  readonly tint: string | null;
  readonly behind: boolean;
  readonly style: Readonly<Record<string, string>>;
}

/** The art disc and the band of the ring a portrait of today draws: art inset 5 % under the ring, whose outer edge is the box. */
export const PORTRAIT_FOOTPRINT = { diameter: 0.9, inset: 0.05 } as const;
/** Art laid out as a square: CSS fits the picture into it by its own proportions (`contain`), as the layout would. */
const SQUARE = { width: 1, height: 1 } as const;
const TOKEN: LookBox = { x: -0.5, y: -0.5, width: 1, height: 1 };

const MODIFIER = 'atlas-token-portrait--';

/** Every custom property `drawPortrait` may set, so a portrait dressed anew lets go of those its last look set. */
export const PORTRAIT_PROPERTIES: readonly string[] = [
  '--atlas-look-clip', '--atlas-look-clip-radius', '--atlas-look-clip-shape',
  '--atlas-look-art-x', '--atlas-look-art-y', '--atlas-look-art-w', '--atlas-look-art-h', '--atlas-look-art-fit', '--atlas-look-art-image',
  '--atlas-look-ring', '--atlas-look-ring-image',
  '--atlas-look-back', '--atlas-look-back-paint', '--atlas-look-back-clip', '--atlas-look-back-shape',
  '--atlas-look-over', '--atlas-look-over-image', '--atlas-look-over-size', '--atlas-look-over-mask',
];

const number = (value: number): string => String(Math.round(value * 10000) / 10000);
const percent = (value: number): string => `${number(value * 100)}%`;
/** `url("…")` for a custom property, its quotes and line breaks escaped. */
export const cssUrl = (url: string): string => `url("${url.replace(/["\\\n]/g, (char) => `\\${char === '\n' ? 'a ' : char}`)}")`;

/** `box` as `inset` of `frame`, both in the same units. */
function inset(box: LookBox, frame: LookBox): string {
  const top = (box.y - frame.y) / frame.height;
  const left = (box.x - frame.x) / frame.width;
  const bottom = (frame.y + frame.height - box.y - box.height) / frame.height;
  const right = (frame.x + frame.width - box.x - box.width) / frame.width;
  return [top, right, bottom, left].map(percent).join(' ');
}

/** The cut of a slice (`ArcCut`) as masks of what lies in `box`, both of which must let the art through. */
function arcMask({ arc, none, full }: ArcCut, box: LookBox): string {
  const centre = `${percent(-box.x / box.width)} ${percent(-box.y / box.height)}`;
  const degrees = (value: number): string => `${number(value)}deg`;
  const ends = isFullTurn(arc) ? 'linear-gradient(black, black)' : `conic-gradient(from ${degrees(arc.at - arc.width / 2)} at ${centre}, transparent, black ${degrees(SOFT_END)} ${degrees(arc.width - SOFT_END)}, transparent ${degrees(arc.width)})`;
  const erase = arc.erasures?.length ? `, ${cssUrl(erasureMask(arc.erasures))}` : '';
  return `${ends}, radial-gradient(${percent(full / box.width)} ${percent(full / box.height)} at ${centre}, transparent ${percent(none / full)}, black)${erase}`;
}

function around(boxes: readonly LookBox[]): LookBox {
  const minX = Math.min(...boxes.map(({ x }) => x));
  const minY = Math.min(...boxes.map(({ y }) => y));
  const maxX = Math.max(...boxes.map(({ x, width }) => x + width));
  const maxY = Math.max(...boxes.map(({ y, height }) => y + height));
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

const clipBox = (clip: NonNullable<LookClip>): LookBox => ('radius' in clip ? { x: -clip.radius, y: -clip.radius, width: clip.radius * 2, height: clip.radius * 2 } : clip.box);

/** What a part shows of itself: the art within its clip, or the slice of it over the ring. */
function shownBox(part: LaidPart): LookBox | null {
  if (part.part === 'over' && part.cut !== 'mask') {
    const pieces = arcShades(part.cut, part.box).flatMap((shade) => shade.pieces);
    return pieces.length > 0 ? boxOf(pieces.flat()) : null;
  }
  if (part.part !== 'art' || part.clip === null) return part.box;
  const clip = clipBox(part.clip);
  const x = Math.max(part.box.x, clip.x);
  const y = Math.max(part.box.y, clip.y);
  return { x, y, width: Math.min(part.box.x + part.box.width, clip.x + clip.width) - x, height: Math.min(part.box.y + part.box.height, clip.y + clip.height) - y };
}

/** The side of the smallest square around the token's centre that holds `box`. */
const reachOf = ({ x, y, width, height }: LookBox): number => 2 * Math.max(-x, -y, x + width, y + height);
/** The square around the token's centre that holds its ring. */
const ringReach = (parts: readonly LaidPart[]): number => reachOf(around([TOKEN, ...parts.flatMap((part) => (part.part === 'ring' ? [part.box] : []))]));
const centred = (side: number): LookBox => ({ x: -side / 2, y: -side / 2, width: side, height: side });

/**
 * The square of the token the portrait shows, never smaller than the token: around the whole silhouette, or, close and
 * for a ring's tile, around the token's centre and no wider than each allows; `cut` where something reaches past that.
 */
export function portraitWindow(parts: readonly LaidPart[], fit: PortraitFit): { view: LookBox; cut: boolean } {
  if (fit === 'token') return { view: TOKEN, cut: false };
  const fitted = fit === 'card' ? parts.filter((part) => part.part !== 'over') : parts;
  const bounds = around([TOKEN, ...fitted.flatMap((part) => shownBox(part) ?? [])]);
  if (fit === 'close') {
    const reach = reachOf(bounds);
    return { view: centred(Math.min(reach, CLOSE_SPAN)), cut: reach > CLOSE_SPAN };
  }
  if (fit === 'ring') {
    const ring = ringReach(parts);
    const reach = Math.max(ring, reachOf(bounds));
    return { view: centred(Math.min(reach, ring * RING_ROOM)), cut: reach > ring * RING_ROOM };
  }
  if (fit === 'silhouette') {
    const rest = reachOf(around([TOKEN, ...parts.flatMap((part) => (part.part === 'over' ? [] : shownBox(part) ?? []))]));
    const most = Math.max(rest, ringReach(parts) * RING_ROOM);
    if (reachOf(bounds) > most) return { view: centred(most), cut: true };
  }
  const side = Math.max(bounds.width, bounds.height);
  return { view: { x: bounds.x + (bounds.width - side) / 2, y: bounds.y + (bounds.height - side) / 2, width: side, height: side }, cut: false };
}

function backgroundPaint(background: ShownBackground, pictureUrl: PortraitLook['pictureUrl']): string | null {
  if (background.kind === 'colour') return background.colour;
  if (background.kind === 'gradient') return `linear-gradient(${background.colours[0]}, ${background.colours[1]})`;
  const url = pictureUrl(background.picture);
  return url === null ? null : `${cssUrl(url)} center / cover no-repeat`;
}

/**
 * The custom properties of a clip other than the disc the stylesheet cuts by default: the ring's shape over its box,
 * with the disc (`round`) taken off. Nothing cuts unframed art.
 */
function clipStyle(clip: LookClip, prefix: string, shape: string | null, round: readonly [string, string]): Record<string, string> {
  return clip === null || 'radius' in clip || shape === null ? {} : { [round[0]]: round[1], [`${prefix}-shape`]: shape };
}

/**
 * How a portrait draws `look` (`layOutLook`): its parts as boxes in percent of the portrait's square, which shows the
 * token's whole silhouette, its circle or its own square (`fit`). `art` is the portrait's own picture, drawn again over
 * the ring where the look has no whole picture of its own; null for none (a ring shown alone). `ghost` asks for the whole
 * art again, unclipped, as a card shows what a drag brings into view. A token without a look draws as a portrait always
 * did, with nothing added.
 */
export function drawPortrait({ shown, pictureUrl }: PortraitLook, art: string | null, fit: PortraitFit = 'silhouette', ghost = false): PortraitDrawing {
  const layout = layOutLook(shown, PORTRAIT_FOOTPRINT, SQUARE);
  const { view, cut } = portraitWindow(layout.parts, fit);
  const classes: string[] = cut ? [`${MODIFIER}${fit === 'close' ? 'close' : 'faded'}`] : [];
  const style: Record<string, string> = {};
  const effects: PortraitEffect[] = [];
  const { ring } = shown;
  const shapeUrl = ring?.shape ? pictureUrl(ring.shape) : null;
  const shape = shapeUrl === null ? null : cssUrl(shapeUrl);
  const wholeArt = shown.art.picture ? pictureUrl(shown.art.picture) : null;
  const shownArt = wholeArt ?? art;
  const fitted = shown.art.picture !== null || ring === null ? 'contain' : 'cover';
  let ringColour: string | null = null;
  let ghostStyle: Record<string, string> | null = null;

  for (const part of layout.parts) {
    if (part.part === 'art') {
      // Art no ring cuts lies whole in its own box, which may reach past the portrait's.
      const frame = part.clip === null ? part.box : clipBox(part.clip);
      const wrapper = inset(frame, view);
      if (wrapper !== (ring === null ? '0% 0% 0% 0%' : '5% 5% 5% 5%')) style['--atlas-look-clip'] = wrapper;
      Object.assign(style, clipStyle(part.clip, '--atlas-look-clip', shape, ['--atlas-look-clip-radius', '0']));
      const box = { x: (part.box.x - frame.x) / frame.width, y: (part.box.y - frame.y) / frame.height, width: part.box.width / frame.width, height: part.box.height / frame.height };
      if (box.x !== 0 || box.y !== 0 || box.width !== 1 || box.height !== 1) {
        Object.assign(style, { '--atlas-look-art-x': percent(box.x), '--atlas-look-art-y': percent(box.y), '--atlas-look-art-w': percent(box.width), '--atlas-look-art-h': percent(box.height) });
      }
      if (shown.art.picture !== null && ring !== null) style['--atlas-look-art-fit'] = fitted;
      if (wholeArt !== null) {
        classes.push(`${MODIFIER}whole-art`);
        style['--atlas-look-art-image'] = cssUrl(wholeArt);
      }
      if (ghost && shownArt !== null) ghostStyle = { '--atlas-look-ghost': inset(part.box, view), '--atlas-look-ghost-image': cssUrl(shownArt), '--atlas-look-ghost-size': fitted };
    } else if (part.part === 'ring' && ring) {
      const box = inset(part.box, view);
      if (box !== '0% 0% 0% 0%') style['--atlas-look-ring'] = box;
      // The stylesheet draws iron from a data URI of 75 KB, read again whenever its ring restyles: a card that is
      // zoomed restyles at every step, so there iron goes by its address too.
      const url = ring.id === IRON_RING_ID && !ghost ? null : pictureUrl(ring.picture);
      if (url !== null) style['--atlas-look-ring-image'] = cssUrl(url);
      if (shown.colour !== null && ring.recolours) {
        ringColour = shown.colour;
        if (ring.id !== IRON_RING_ID) classes.push(`${MODIFIER}grey-ring`);
      }
    } else if (part.part === 'background' && shown.background) {
      const paint = backgroundPaint(shown.background, pictureUrl);
      if (paint === null) continue;
      classes.push(`${MODIFIER}backed`);
      Object.assign(style, { '--atlas-look-back': inset(part.box, view), '--atlas-look-back-paint': paint }, clipStyle(part.clip, '--atlas-look-back', shape, ['--atlas-look-back-clip', 'none']));
    } else if (part.part === 'over' && shownArt !== null) {
      const mask = shown.over?.kind === 'mask' ? pictureUrl(shown.over.mask) : null;
      // Unmasked, the whole picture would lie over the ring: until its mask is there none does, as on the map.
      if (shown.over?.kind === 'mask' && mask === null) continue;
      classes.push(`${MODIFIER}over`);
      Object.assign(style, {
        '--atlas-look-over': inset(part.box, view),
        '--atlas-look-over-image': cssUrl(shownArt),
        '--atlas-look-over-size': fitted,
        ...(part.cut !== 'mask' && { '--atlas-look-over-mask': arcMask(part.cut, part.box) }),
        ...(mask !== null && { '--atlas-look-over-mask': cssUrl(mask) }),
      });
    } else if (part.part === 'effect') {
      const effect = shown.effects[part.index];
      // Its still: a moving one may be a video, which no stylesheet can paint.
      const url = effect ? pictureUrl(effect.picture) : null;
      const tint = effect?.tinted && shown.colour !== null ? { '--atlas-look-effect-tint': shown.colour } : {};
      if (effect && url !== null) effects.push({ index: part.index, tint: effect.tinted ? shown.colour : null, behind: effect.at === 'behind', style: { '--atlas-look-effect': inset(part.box, view), '--atlas-look-effect-image': cssUrl(url), ...tint } });
    }
  }
  // Layers of their own stack below and above the token's parts only within the portrait.
  if (ghostStyle !== null || effects.length > 0) classes.push(`${MODIFIER}layered`);
  return { framed: ring !== null, classes, style, ringColour, wholeArt: wholeArt !== null, ghost: ghostStyle, effects };
}
