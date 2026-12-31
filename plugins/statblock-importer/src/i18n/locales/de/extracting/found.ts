import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Seite {done} von {total} wird gelesen',
  'found.stop': 'Lesen anhalten',
  'found.pagesSkipped': { one: '{count} Seite konnte nicht gelesen werden und wurde übersprungen: {pages}.', other: '{count} Seiten konnten nicht gelesen werden und wurden übersprungen: {pages}.' },
  'found.failed': 'Das Lesen wurde abgebrochen: {message}',
  'found.tryAgain': 'Erneut versuchen',
} satisfies Translation;
