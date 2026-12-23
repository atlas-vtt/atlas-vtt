import type { Translation } from '../../types';

export const fix = {
  'fix.pointHint': 'Trascina sulle parole di {field}. Esc per annullare.',
  'fix.changed': { one: '{field}: modificato in {count} statblock.', other: '{field}: modificato in {count} statblock.' },
  'fix.here': '{field}: corretto in questo statblock.',
  'fix.nothing': '{field}: nessuna modifica.',
  'fix.kept': { one: '{count} che hai verificato ha mantenuto il proprio valore.', other: '{count} che hai verificato hanno mantenuto il proprio valore.' },
  'fix.changeToo': { one: 'Modifica anche questo', other: 'Modifica anche quelli' },
  'fix.differ': { one: '{count} differisce dalla tua correzione su {name}.', other: '{count} differiscono dalla tua correzione su {name}.' },
  'fix.show': 'Mostra',
  'fix.undo': 'Annulla',
  'book.ready': 'Tutti i campi verificati. Pronto per l’importazione.',
} satisfies Translation;
