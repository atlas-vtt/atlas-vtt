import type { PageArt } from '../cutOut';

/** Page art as its drawing alone tells it. */
export type PageDrawing = Omit<PageArt, 'print'>;
