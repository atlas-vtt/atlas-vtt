import type { Message } from '../../types';

/** What the importer says where Atlas VTT, which it works inside, is not there or not the version it is built for. */
export const atlas = {
  'atlas.missing': 'The statblock importer works inside Atlas VTT. Install or enable Atlas VTT to use it.',
  'atlas.older': 'This version of Atlas VTT is too old for the statblock importer. Update Atlas VTT to use it.',
  'atlas.newer': 'This version of Atlas VTT is newer than the statblock importer knows. Update the Atlas Statblock Importer to use it.',
} satisfies Record<string, Message>;
