import type { Translation } from '../../types';

export const recognition = {
  'recognition.running': 'Gescannte Seiten werden gelesen… {done} von {total}',
  'recognition.stopped': 'Gescannte Seiten gelesen: {done} von {total}',
  'recognition.failed': 'Gescannte Seiten konnten nicht gelesen werden: {message}',
  'recognition.stop': 'Anhalten',
  'recognition.goOn': 'Fortsetzen',
} satisfies Translation;
