import { isRecord } from '../../utils/guards';
import type { SheetFrame } from './measureRing';

/** One ring of a Foundry ring set: where it lies on the sheet, its background, and its band. */
export interface FoundrySetRing {
  readonly ring: SheetFrame;
  readonly background?: SheetFrame;
  /** The band's width in the frame's half widths; its inner edge is always at two thirds of them. */
  readonly thickness: number;
}

export interface FoundrySet {
  /** The sheet's file name the set names (`meta.image`), if it names one. */
  readonly image?: string;
  readonly ring: FoundrySetRing;
}

/** Where every Foundry ring's band begins, in its frame's half widths. */
export const FOUNDRY_INNER_EDGE = 2 / 3;
const RING_SUFFIX = '-ring';
const BACKGROUND_SUFFIX = '-ring-bkg';

function frameOf(value: unknown): SheetFrame | null {
  const frame = isRecord(value) && isRecord(value.frame) ? value.frame : null;
  const numbers = frame && ['x', 'y', 'w', 'h'].every((key) => typeof frame[key] === 'number' && Number.isFinite(frame[key]));
  return numbers && (frame.w as number) > 0 && (frame.h as number) > 0 ? { x: frame.x as number, y: frame.y as number, w: frame.w as number, h: frame.h as number } : null;
}

/**
 * The ring a Foundry ring set (a sprite sheet's `.json`) gives a token of one square: the frame whose
 * `gridTarget` is nearest to 1, the larger on a tie, with its background. Null where the file is no ring set.
 */
export function readFoundrySet(json: unknown): FoundrySet | null {
  if (!isRecord(json) || !isRecord(json.frames)) return null;
  const rings = Object.entries(json.frames)
    .filter(([name]) => name.endsWith(RING_SUFFIX))
    .flatMap(([name, value]) => {
      const ring = frameOf(value);
      if (!ring || !isRecord(value)) return [];
      const target = typeof value.gridTarget === 'number' ? value.gridTarget : 1;
      const thickness = typeof value.ringThickness === 'number' && value.ringThickness > 0 ? value.ringThickness : 0.12;
      const background = frameOf((json.frames as Record<string, unknown>)[`${name.slice(0, -RING_SUFFIX.length)}${BACKGROUND_SUFFIX}`]);
      return [{ ring, thickness, target, ...(background && { background }) }];
    })
    .sort((a, b) => Math.abs(a.target - 1) - Math.abs(b.target - 1) || b.target - a.target);
  const chosen = rings[0];
  if (!chosen) return null;
  const image = isRecord(json.meta) && typeof json.meta.image === 'string' ? json.meta.image : undefined;
  const { target: _target, ...ring } = chosen;
  return { ...(image !== undefined && { image }), ring };
}

/** The width in token diameters that puts a Foundry ring's band on the square's edge. */
export const foundrySpan = (thickness: number): number => 1 / (FOUNDRY_INNER_EDGE + thickness);
