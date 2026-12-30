import type { WholeArt } from '../../atlas/atlasLibrary';
import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { PageArt } from '../cutOut';
import type { PointAnswer, PointRequest } from './pointProtocol';

/** Messages between `CutClient` (main thread) and `cutWorker`. All places are in the pixels of the page's art. */

/** A correction of the user's, in pixels: x, y pairs along the stroke. */
export interface Stroke {
  readonly keep: boolean;
  readonly radius: number;
  readonly points: readonly number[];
}

/** What is wanted of a figure. */
export type CutWish =
  /** As its page shows it, with its outline in the points of the page's `area` where that is given. */
  | { readonly kind: 'figure'; readonly area?: Rect }
  /** As a token's pictures: `square` of it `side` pixels wide, and the whole. */
  | { readonly kind: 'token'; readonly square: Rect; readonly side: number }
  /** Only looked for, to be cut from finer art next (`finer`). */
  | { readonly kind: 'find' }
  /** No figure: the worker makes itself ready for the first. */
  | { readonly kind: 'warm' };

export interface CutRequest {
  /** What names the art in the worker, which keeps the last few to answer corrections of them at once. */
  readonly key: string;
  /** The art and the square framed on it, its pixels transferred; without, the art kept under `key`, or the answer is `gone`. */
  readonly from?: {
    readonly art: PageArt;
    readonly framed: Rect;
    /** The art is a finer picture of a place whose figure was found under this key with these strokes: that figure is cut, none looked for. */
    readonly finer?: { readonly key: string; readonly strokes: readonly Stroke[] };
    /** The square was moved from the one of this key: its figure is meant, of whose art this one shows the part `area`. */
    readonly like?: { readonly key: string; readonly area: Rect };
    /** `art.bare` may alias `art.art` for uncorrected stored figures; do not retain in `held` for interactive brush strokes. */
    readonly onlyArt?: boolean;
  };
  readonly strokes: readonly Stroke[];
  readonly wish: CutWish;
}

/** What Atlas makes a token from (`WholeArt` of its API). */
export interface TokenPictures {
  /** The token's square. */
  readonly image: ArrayBuffer;
  /** The figure alone, trimmed to itself. */
  readonly whole: WholeArt;
}

export type CutAnswer =
  /** On a clear ground, as large as the art; `null` where no figure was found. `outline` is traced in the worker when `area` was given. */
  | { readonly kind: 'figure'; readonly figure: PageBitmap | null; readonly outline?: string }
  /** `null` where no figure was found. */
  | { readonly kind: 'token'; readonly pictures: TokenPictures | null }
  /** The longer side in pixels of the figure found; `null` for none. */
  | { readonly kind: 'found'; readonly side: number | null }
  | { readonly kind: 'warmed' }
  | { readonly kind: 'gone' }
  | { readonly kind: 'failed'; readonly message: string };

export interface CutRequestMessage {
  readonly id: number;
  readonly request: CutRequest | PointRequest;
}

export interface CutAnswerMessage {
  readonly id: number;
  readonly answer: CutAnswer | PointAnswer;
}
