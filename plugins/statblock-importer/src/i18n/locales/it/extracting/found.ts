import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Lettura pagina {done} di {total}',
  'found.stop': 'Ferma lettura',
  'found.pagesSkipped': { one: 'Impossibile leggere {count} pagina, che è stata saltata: {pages}.', other: 'Impossibile leggere {count} pagine, che sono state saltate: {pages}.' },
  'found.zero': { one: 'Nessuno statblock trovato in {count} pagina.', other: 'Nessuno statblock trovato in {count} pagine.' },
  'found.failed': 'La lettura si è fermata: {message}',
  'found.tryAgain': 'Riprova',
  'found.chooseAnother': 'Scegli un altro PDF',
} satisfies Translation;
