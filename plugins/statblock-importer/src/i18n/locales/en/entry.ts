import type { Message } from '../../types';

export const entry = {
  'entry.command': 'Import statblocks from a PDF…',
  'entry.startCommand': 'Show statblock books in Atlas VTT',
  'entry.ribbon': 'Show statblock books in Atlas VTT',
  'entry.fileMenu': 'Import statblocks…',
  'entry.pickPlaceholder': 'Choose a PDF of this vault',
  'entry.fromComputer': 'From your computer…',
  'entry.fromComputerHint': 'A PDF outside this vault',
  'entry.watchFolder': 'Watch a folder…',
  'entry.watchFolderHint': 'Every PDF put there is added',
  'entry.noPdfs': 'This vault holds no PDFs.',
  'entry.pill': 'Statblocks: {file} {percent} %',
  'entry.pillReview': 'Statblocks: {file} · review',
  'entry.pillMore': { one: '{pill} · {count} more', other: '{pill} · {count} more' },
  'entry.pillHint': 'Go on with this import',
  'entry.notPdf': '{file} is not a PDF.',
} satisfies Record<string, Message>;
