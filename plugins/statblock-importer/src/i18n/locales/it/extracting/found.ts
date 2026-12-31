import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Lettura pagina {done} di {total}',
  'found.stop': 'Ferma lettura',
  'found.pagesSkipped': { one: 'Impossibile leggere {count} pagina, che è stata saltata: {pages}.', other: 'Impossibile leggere {count} pagine, che sono state saltate: {pages}.' },
  'found.failed': 'La lettura si è fermata: {message}',
  'found.tryAgain': 'Riprova',
} satisfies Translation;
