import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Seite {done} von {total} wird gelesen',
  'found.stop': 'Lesen anhalten',
  'found.pagesSkipped': { one: '{count} Seite konnte nicht gelesen werden und wurde übersprungen: {pages}.', other: '{count} Seiten konnten nicht gelesen werden und wurden übersprungen: {pages}.' },
  'found.zero': { one: 'Keine Statblöcke auf {count} Seite gefunden.', other: 'Keine Statblöcke auf {count} Seiten gefunden.' },
  'found.failed': 'Das Lesen wurde abgebrochen: {message}',
  'found.tryAgain': 'Erneut versuchen',
  'found.chooseAnother': 'Anderes PDF wählen',
} satisfies Translation;
