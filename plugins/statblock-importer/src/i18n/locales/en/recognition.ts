import type { Message } from '../../types';

/** Our recogniser reading a scanned book's pages in the background, which teaching the book reads. */
export const recognition = {
  'recognition.running': 'Reading scanned pages… {done} of {total}',
  'recognition.stopped': 'Scanned pages read: {done} of {total}',
  'recognition.failed': 'Scanned pages could not be read: {message}',
  'recognition.stop': 'Stop',
  'recognition.goOn': 'Go on',
} satisfies Record<string, Message>;
