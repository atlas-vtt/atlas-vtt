import type { Message } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const entry = {
  'entry.command': 'Import statblocks from a PDF…',
  'entry.startCommand': 'Show statblock books in Atlas VTT',
  'entry.ribbon': 'Show statblock books in Atlas VTT',
  'entry.fileMenu': 'Import statblocks…',
  'entry.pill': 'Statblocks: {file} {percent} %',
  'entry.pillReview': 'Statblocks: {file} · review',
  'entry.pillMore': { one: '{pill} · {count} more', other: '{pill} · {count} more' },
  'entry.pillHint': 'Go on with this import',
} satisfies Record<string, Message>;
