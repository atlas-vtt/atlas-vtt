import type { Message } from '../../types';

/**
 * The texts of a build that reads books and makes tokens, and extracts no statblocks, where the whole plugin's would
 * speak of extracting them.
 */
export const tokens = {
  'tokens.command': 'Open a PDF as a book…',
  'tokens.showBooks': 'Show books in Atlas VTT',
  'tokens.fileMenu': 'Open as a book',
  'tokens.untitled': 'Untitled book',
  'tokens.findPlaceholder': 'Page or text',
  'tokens.count': { one: '{count} token', other: '{count} tokens' },
  'tokens.sheet': 'Tokens {count}',
  'tokens.saved.pictures': 'The book\'s tokens',
  'tokens.saved.more': { one: '{count} more token', other: '{count} more tokens' },
  'tokens.saved.done': 'Done',
  'tokens.collectionHint': 'Every token goes into this collection of Atlas\'s library.',
  'tokens.folder': 'Folder for the token pictures',
  'tokens.undo.hint': 'Removed pictures go to the trash; any you changed since stay.',
  'tokens.undone': 'Import undone.',
  'tokens.importing.title': 'Importing tokens',
  'tokens.undonePictures': { one: 'Removed {count} picture.', other: 'Removed {count} pictures.' },
  'tokens.atlas.missing': 'Atlas VTT - Books works inside Atlas VTT. Install or enable Atlas VTT to use it.',
  'tokens.atlas.older': 'This version of Atlas VTT is too old for Atlas VTT - Books. Update Atlas VTT to use it.',
  'tokens.atlas.newer': 'This version of Atlas VTT is newer than Atlas VTT - Books knows. Update Atlas VTT - Books to use it.',
} satisfies Record<string, Message>;
