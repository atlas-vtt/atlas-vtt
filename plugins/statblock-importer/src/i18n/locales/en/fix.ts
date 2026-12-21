import type { Message } from '../../types';

/** Checking and fixing a book's values: the question about a value, pointing at its words, the line over a fix's spread, the fixes. */
export const fix = {
  'fix.pointHint': 'Drag over the words of {field}. Escape cancels.',
  'fix.changed': { one: '{field}: changed in {count} statblock.', other: '{field}: changed in {count} statblocks.' },
  'fix.here': '{field}: fixed in this statblock.',
  'fix.nothing': '{field}: nothing changed.',
  'fix.kept': { one: '{count} you checked kept its value.', other: '{count} you checked kept their value.' },
  'fix.changeToo': { one: 'Change it too', other: 'Change those too' },
  'fix.differ': { one: '{count} differs from your fix on {name}.', other: '{count} differ from your fix on {name}.' },
  'fix.show': 'Show',
  'fix.undo': 'Undo',
  'book.ready': 'Every field checked. Ready to import.',
} satisfies Record<string, Message>;
