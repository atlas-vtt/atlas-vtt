import type { Translation } from '../../types';

export const recognition = {
  'recognition.running': 'Lettura delle pagine scansionate… {done} di {total}',
  'recognition.stopped': 'Pagine scansionate lette: {done} di {total}',
  'recognition.failed': 'Impossibile leggere le pagine scansionate: {message}',
  'recognition.stop': 'Ferma',
  'recognition.goOn': 'Continua',
} satisfies Translation;
