import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const library = {
  'library.nothingFoundNotice': 'No statblocks found in {title}. It stays in your books, where you can read it again or delete it.',
} satisfies Record<string, Message>;
