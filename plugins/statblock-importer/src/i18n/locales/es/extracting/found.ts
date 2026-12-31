import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Leyendo página {done} de {total}',
  'found.stop': 'Detener lectura',
  'found.pagesSkipped': { one: 'No se pudo leer {count} página y se omitió: {pages}.', other: 'No se pudieron leer {count} páginas y se omitieron: {pages}.' },
  'found.failed': 'La lectura se detuvo: {message}',
  'found.tryAgain': 'Volver a intentarlo',
} satisfies Translation;
