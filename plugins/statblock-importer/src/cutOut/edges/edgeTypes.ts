import type { RenderedImage } from '../../source/pdfTypes';

/** How uniform the page ground behind the figure is, inferred from sure-background pixels. */
export type GroundKind = 'plain' | 'textured' | 'complex';

/** Which borders of the image the settled figure reaches. */
export interface BorderTouches {
  readonly top: boolean;
  readonly right: boolean;
  readonly bottom: boolean;
  readonly left: boolean;
  readonly any: boolean;
}

/** Facts the caller can judge a cut-out by so an empty or weak cut never passes silently. */
export interface EdgeFacts {
  /** Fraction of pixels with settled alpha at least half (`0..1`). */
  readonly keptShare: number;
  /** Mean settled alpha over the whole image (`0..1`). */
  readonly meanAlpha: number;
  /** True when essentially nothing survived (`keptShare < 0.002` or no pixel reaches half alpha). */
  readonly empty: boolean;
  /** True when the kept share is below the minimum token threshold (`keptShare < 0.01`). */
  readonly nearlyEmpty: boolean;
  /** How cleanly foreground and background separate along the settled edge (`0..1`). */
  readonly edgeConfidence: number;
  /** Which edges of the image the figure touches (for clean cropped borders). */
  readonly touchesBorder: BorderTouches;
  /** Ground type used to choose between ground-field and general scene matting. */
  readonly groundKind: GroundKind;
  /** Effective adaptive transition band width in pixels. */
  readonly bandWidth: number;
}

/** Settled figure image together with diagnostic facts for the caller. */
export interface SettledCutOut {
  readonly image: RenderedImage;
  readonly facts: EdgeFacts;
}

/** One half-resolution or coarser RGB pyramid level built once from `bare`. */
export interface RgbPyramidLevel {
  readonly width: number;
  readonly height: number;
  readonly r: Float32Array;
  readonly g: Float32Array;
  readonly b: Float32Array;
}

/** Reusable per-image buffers kept across brush-stroke refinements of the same `bare` picture. */
export interface EdgeScratch {
  readonly cleanP: Uint8Array;
  readonly bgDiff: Uint8Array;
  readonly alpha: Float32Array;
  readonly extBg: Uint8Array;
  readonly reachable: Uint8Array;
  readonly depth: Uint16Array;
  readonly bfsQ: Int32Array;
  readonly bgHalfR: Float32Array;
  readonly bgHalfG: Float32Array;
  readonly bgHalfB: Float32Array;
  readonly distHalf: Uint8Array;
  readonly halfQ: Int32Array;
}

/** Reusable per-level buffers for multi-level foreground estimation. */
export interface ForegroundLevelScratch {
  readonly a: Float32Array;
  readonly fr: Float32Array;
  readonly fg: Float32Array;
  readonly fb: Float32Array;
  readonly br: Float32Array;
  readonly bg: Float32Array;
  readonly bb: Float32Array;
}

/** Prepared per-picture data reusable across repeated calls on the same `bare` (e.g. brush strokes). */
export interface PreparedEdgePicture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  /** Half-resolution (index 0) down to <= 16 px RGB pyramid. */
  readonly pyramid: readonly RgbPyramidLevel[];
  readonly scratch: EdgeScratch;
  readonly fgScratch: readonly ForegroundLevelScratch[];
}

/** Summary returned by an alpha solver for `EdgeFacts`. */
export interface SolveStats {
  readonly edgeConfidence: number;
  readonly bandWidth: number;
}
