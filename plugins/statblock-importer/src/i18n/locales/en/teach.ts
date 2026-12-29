import type { Message } from '../../types';

/** Teaching a book with text by boxing its statblocks: the bar, the question by a statblock, the hints. */
export const teach = {
  'teach.reading': 'Reading again…',
  'teach.settled': { one: 'Confident now: {count} statblock found.', other: 'Confident now: {count} statblocks found.' },
  'teach.failed': 'The book could not be read again, so nothing was changed: {message}',
} satisfies Record<string, Message>;
