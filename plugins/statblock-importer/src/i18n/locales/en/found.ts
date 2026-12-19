import type { Message } from '../../types';

export const found = {
  'found.reading': 'Reading page {done} of {total}',
  'found.stop': 'Stop reading',
  'found.countLive': { one: '{count} statblock found', other: '{count} statblocks found' },
  'found.pagesSkipped': { one: '{count} page could not be read and was skipped: {pages}.', other: '{count} pages could not be read and were skipped: {pages}.' },
  'found.zero': { one: 'No statblocks found on {count} page.', other: 'No statblocks found on {count} pages.' },
  'found.refused.missing-file': 'The PDF is no longer where it was.',
  'found.failed': 'The reading stopped: {message}',
  'found.tryAgain': 'Try again',
  'found.chooseAnother': 'Choose another PDF',
} satisfies Record<string, Message>;
