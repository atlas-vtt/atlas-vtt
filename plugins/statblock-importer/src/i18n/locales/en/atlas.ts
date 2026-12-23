import type { Message } from '../../types';

/** What Atlas VTT - Books says where Atlas VTT, which it works inside, is not there or not the version it is built for. */
export const atlas = {
  'atlas.missing': 'Atlas VTT - Books works inside Atlas VTT. Install or enable Atlas VTT to use it.',
  'atlas.older': 'This version of Atlas VTT is too old for Atlas VTT - Books. Update Atlas VTT to use it.',
  'atlas.newer': 'This version of Atlas VTT is newer than Atlas VTT - Books knows. Update Atlas VTT - Books to use it.',
} satisfies Record<string, Message>;
