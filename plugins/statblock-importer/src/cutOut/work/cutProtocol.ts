import type { Rect } from '../../geometry/rect';
import type { PageBitmap } from '../../worker/protocol';
import type { PageArt } from '../cutOut';

/** Messages between `CutClient` (main thread) and `cutWorker`. All places are in the pixels of the page's art. */

/** A correction of the user's, in pixels: x, y pairs along the stroke. */
export interface Stroke {
  readonly keep: boolean;
  readonly radius: number;
  readonly points: readonly number[];
}

/** How a figure is asked for: with these corrections. */
export interface CutAsk {
  /** What names the art in the worker, which keeps the last few to answer corrections of them at once. */
  readonly key: string;
  readonly strokes: readonly Stroke[];
}

export type CutRequest =
  /** A figure cut from art handed over; its pixels are transferred. */
  | ({ readonly kind: 'cut'; readonly art: PageArt; readonly framed: Rect } & CutAsk)
  /** One of art the worker still has; it answers `gone` where it has let it go. */
  | ({ readonly kind: 'again' } & CutAsk)
  /** The same as a token's pictures: `square` of it `side` pixels wide, and the whole. */
  | ({ readonly kind: 'token'; readonly square: Rect; readonly side: number } & CutAsk);

/** What Atlas makes a token from (`WholeArt` of its API). */
export interface TokenPictures {
  /** The token's square. */
  readonly image: ArrayBuffer;
  readonly whole: {
    /** The figure alone, trimmed to itself. */
    readonly image: ArrayBuffer;
    /** The token's square over it, in fractions of its width. */
    readonly frame: { readonly x: number; readonly y: number; readonly side: number };
  };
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
  readonly request: CutRequest;
}

export interface CutAnswerMessage {
  readonly id: number;
  readonly answer: CutAnswer;
}
