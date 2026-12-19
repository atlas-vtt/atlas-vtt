import type { Message } from '../../types';

/** Teaching a book with text by boxing its statblocks: the bar, the question by a statblock, the hints. */
export const teach = {
  'teach.reading': 'Reading again…',
  'teach.ask': 'Is this a statblock?',
  'teach.yes': 'Yes',
  'teach.adjust': 'Adjust',
  'teach.no': 'No',
  'teach.boxHint': 'Drag a box around a whole statblock, or Shift+drag its parts and press Escape when done.',
  'teach.adjustHint': 'Drag the statblock\'s box. Shift+drag adds a part. Escape cancels.',
  'teach.settled': { one: 'Confident now: {count} statblock found.', other: 'Confident now: {count} statblocks found.' },
  'teach.failed': 'The book could not be read again: {message}',
  'teach.held': 'The teaching kept for this book could not be read, so it stays as it is and what you teach now is saved in {file}.',
  'teach.part': 'Part {number}',
} satisfies Record<string, Message>;
