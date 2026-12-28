import type { RingDefaults } from '../../../../ringPanel/cardFrame';
import type { PaintedSavedVellum } from '../../../../ringPanel/vellum/savedVellum';
import type { WholeArt } from '../../../../ringPanel/wholeArt';
import type { PreparedCropBytes } from './savePreparationKeys';
import type { TokenPreview } from './types';

export interface PreparedSaveCard {
  readonly crop?: Promise<PreparedCropBytes>;
  readonly whole?: Promise<WholeArt | null>;
  readonly vellum?: Promise<PaintedSavedVellum | null>;
}

/** Lookup handed to `saveTokenPreviews` so it reuses whatever background preparation finished for each card's current state. */
export interface PreparedSaveLookup {
  pause(): void;
  resume(): void;
  takeForSave(preview: TokenPreview, framed: boolean, cutPaper: boolean, defaults: RingDefaults, signal?: AbortSignal): PreparedSaveCard;
}
