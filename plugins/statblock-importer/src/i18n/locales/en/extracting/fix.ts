import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const fix = {
  'ask.read': 'Read here',
  'ask.unread': 'Nothing read here',
  'ask.misfit': 'Read as printed: it fits no field',
  'ask.dragHint': 'Drag over it, or',
  'ask.right': 'Right',
  'ask.empty': 'Empty',
  'ask.type': 'Type',
  'ask.set': 'Set',
  'ask.allRight': 'All right',
  'fix.point': 'Point on page',
  'fix.badText': 'The page reads “{text}” here. Type the value:',
  'fix.noText': 'No text there. Type it:',
  'fix.outside': 'That’s outside this statblock.',
  'fix.addPart': 'Add it as a part',
  'fix.changedMark': 'Changed by your fix',
  'fix.list': 'Fixes ({count})…',
  'fix.listTitle': 'Fixes',
  'fix.row': '{field} · {name} · page {page}',
  'fix.lost': 'statblock no longer found',
  'fix.remove': 'Remove fix',
  'fix.none': 'No fixes yet.',
  'book.nextToCheck': 'Next to check',
  'book.toCheck': '{count} to check',
  'book.allChecked': 'All checked',
} satisfies Record<string, Message>;
