import type { Message } from '../../types';

export const scan = {
  'scan.unnamed': 'Unnamed statblock',
  'scan.opening': 'Opening {file}…',
  'scan.page': 'Page {page} of {total}',
  'scan.fit.lackMore': { one: '{count} more', other: '{count} more' },
  'scan.undo.hint': 'Removed files go to the trash. Files you changed since stay, and so does the template.',
} satisfies Record<string, Message>;
