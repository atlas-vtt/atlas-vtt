import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Nuova lettura…',
  'teach.boxHint': 'Trascina un riquadro intorno a un intero statblock, oppure Maiusc+trascina sulle sue parti e premi Esc al termine.',
  'teach.adjustHint': 'Trascina il riquadro dello statblock. Maiusc+trascina aggiunge una parte. Esc per annullare.',
  'teach.settled': { one: 'Ora è chiaro: {count} statblock trovato.', other: 'Ora è chiaro: {count} statblock trovati.' },
  'teach.failed': 'Impossibile rileggere il libro: {message}',
} satisfies Translation;
