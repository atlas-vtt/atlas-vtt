import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const found = {
  'found.reading': 'Reading page {done} of {total}',
  'found.stop': 'Stop reading',
  'found.pagesSkipped': { one: '{count} page could not be read and was skipped: {pages}.', other: '{count} pages could not be read and were skipped: {pages}.' },
  'found.zero': { one: 'No statblocks found on {count} page.', other: 'No statblocks found on {count} pages.' },
  'found.failed': 'The reading stopped: {message}',
  'found.tryAgain': 'Try again',
  'found.chooseAnother': 'Choose another PDF',
} satisfies Record<string, Message>;
