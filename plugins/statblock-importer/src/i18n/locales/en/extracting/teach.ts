import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const teach = {
  'teach.held': 'The teaching kept for this book could not be read, so it stays as it is and what you teach now is saved in {file}.',
} satisfies Record<string, Message>;
