import type { Message } from '../../types';

export const entry = {
  'entry.pickPlaceholder': 'Choose a PDF of this vault',
  'entry.fromComputer': 'From your computer…',
  'entry.fromComputerHint': 'A PDF outside this vault',
  'entry.watchFolder': 'Watch a folder…',
  'entry.watchFolderHint': 'Every PDF put there is added',
  'entry.noPdfs': 'This vault holds no PDFs.',
  'entry.notPdf': '{file} is not a PDF.',
} satisfies Record<string, Message>;
