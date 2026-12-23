import type { Message } from '../../types';

export const undo = {
  'undo.title': 'Undo import?',
  'undo.notes': { one: '{count} statblock note is removed.', other: '{count} statblock notes are removed.' },
  'undo.confirm': 'Undo import',
  'undo.cancel': 'Cancel',
  'undo.failed': 'The import could not be undone: {message} Nothing was taken back. Try again.',
} satisfies Record<string, Message>;
