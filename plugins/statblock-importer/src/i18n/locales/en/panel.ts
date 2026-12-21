import type { Message } from '../../types';

/** A book's panel over the Atlas view, and the stash of panels put away. */
export const panel = {
  'panel.stashKey': 'Stash ({key})',
  'panel.closeKey': 'Close ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Full screen',
  'panel.float': 'Exit full screen',
  'panel.stashed': 'Stashed books',
  'panel.stashCount': { one: '{count} stashed book', other: '{count} stashed books' },
  'panel.closeNamed': 'Close {name}',
  'panel.showStashed': 'Brings the book back',
  'panel.failed': 'The book could not be shown.',
  'panel.window': 'Open in new window',
  'panel.back': 'Back to Atlas',
} satisfies Record<string, Message>;
