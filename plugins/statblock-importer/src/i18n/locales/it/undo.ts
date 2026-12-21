import type { Translation } from '../../types';

export const undo = {
  'undo.title': 'Annullare l’importazione?',
  'undo.notes': { one: '{count} nota di statblock viene rimossa.', other: '{count} note di statblock vengono rimosse.' },
  'undo.confirm': 'Annulla importazione',
  'undo.cancel': 'Annulla',
  'undo.failed': 'Impossibile annullare l’importazione: {message} Nulla è stato modificato. Riprova.',
} satisfies Translation;
