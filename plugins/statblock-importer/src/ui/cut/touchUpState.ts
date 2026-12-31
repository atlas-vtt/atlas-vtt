import { cutWith, type CutChoice, type CutMark } from '../../cutOut/cutChoice';

/**
 * The strokes of a square touched up, and the way back through what was done to them in this visit. The draft holds the
 * strokes; these are the steps around it. Pure.
 */

type Marks = readonly CutMark[];

export interface TouchUpSteps {
  readonly past: readonly Marks[];
  readonly future: readonly Marks[];
}

export const NO_STEPS: TouchUpSteps = { past: [], future: [] };

export type TouchUpAction =
  | { readonly type: 'stroke'; readonly mark: CutMark }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  /** Every stroke goes; Undo brings them back. */
  | { readonly type: 'startOver' };

export interface TouchedUp {
  readonly cut: CutChoice;
  readonly steps: TouchUpSteps;
}

/** The square's strokes and the way back after `action`; `null` where it changes nothing. */
export function touchUp(cut: CutChoice | undefined, { past, future }: TouchUpSteps, action: TouchUpAction): TouchedUp | null {
  const marks = cut?.marks ?? [];
  const choiceOf = (next: Marks): CutChoice => cutWith(cut?.at, next);
  switch (action.type) {
    case 'stroke':
      return { cut: choiceOf([...marks, action.mark]), steps: { past: [...past, marks], future: [] } };
    case 'undo': {
      // Strokes of an earlier visit are taken back one by one.
      const before = past.at(-1) ?? (marks.length > 0 ? marks.slice(0, -1) : null);
      return before && { cut: choiceOf(before), steps: { past: past.slice(0, -1), future: [...future, marks] } };
    }
    case 'redo': {
      const after = future.at(-1);
      return after ? { cut: choiceOf(after), steps: { past: [...past, marks], future: future.slice(0, -1) } } : null;
    }
    case 'startOver':
      return marks.length > 0 ? { cut: choiceOf([]), steps: { past: [...past, marks], future: [] } } : null;
  }
}

/** The brush's width in CSS pixels: the same on the screen at every zoom, so zooming in paints finer. */
export const BRUSH = { least: 6, most: 160, first: 36 } as const;
/** How far along the slider, from 0 to 100, a brush of `size` stands: each step widens it by the same share. */
export const brushStep = (size: number): number => Math.round((Math.log(size / BRUSH.least) / Math.log(BRUSH.most / BRUSH.least)) * 100);
export const brushSize = (step: number): number => Math.round(BRUSH.least * (BRUSH.most / BRUSH.least) ** (Math.min(100, Math.max(0, step)) / 100) * 10) / 10;
/** What a press of [ or ] moves the slider by. */
export const BRUSH_KEY_STEP = 6;
