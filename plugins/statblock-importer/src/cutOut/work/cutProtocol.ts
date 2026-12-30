import type { WholeArt } from '../../atlas/atlasLibrary';
import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { PageArt } from '../cutOut';
import type { PointAnswer, PointRequest, SeenBefore } from './pointProtocol';

/** Messages between `CutClient` (main thread) and `cutWorker`. All places are in the pixels of the page's art. */

/** A correction of the user's, in pixels: x, y pairs along the stroke. */
export interface Stroke {
  readonly keep: boolean;
  readonly radius: number;
  readonly points: readonly number[];
}

/** A figure as its page shows it, or as a token's pictures: `square` of it `side` pixels wide, and the whole. */
export type CutWish = { readonly kind: 'figure' } | { readonly kind: 'token'; readonly square: Rect; readonly side: number };

export interface CutRequest {
  /** What names the art in the worker, which keeps the last few to answer corrections of them at once. */
  readonly key: string;
  /** The art and the square framed on it, its pixels transferred; without, the art kept under `key`, or the answer is `gone`. `seen`: the figure is the one pointed at before. */
  readonly from?: { readonly art: PageArt; readonly framed: Rect; readonly seen?: SeenBefore };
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
  /** On a clear ground, as large as the art; `null` where no figure was found. */
  | { readonly kind: 'figure'; readonly figure: PageBitmap | null }
  /** `null` where no figure was found. */
  | { readonly kind: 'token'; readonly pictures: TokenPictures | null }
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
