import type { Paging } from '../../src/read/spreads';

/** Two pages, the first alone on the right. */
export const SPREAD: Paging = { layout: 'spread', firstPagePaired: false };
/** Two pages, the first beside the second. */
export const PAIRED: Paging = { layout: 'spread', firstPagePaired: true };
export const SINGLE: Paging = { layout: 'single', firstPagePaired: false };
