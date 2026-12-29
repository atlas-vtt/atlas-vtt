import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Nuova lettura…',
  'teach.settled': { one: 'Ora è chiaro: {count} statblock trovato.', other: 'Ora è chiaro: {count} statblock trovati.' },
  'teach.failed': 'Impossibile rileggere il libro, quindi nulla è cambiato: {message}',
} satisfies Translation;
