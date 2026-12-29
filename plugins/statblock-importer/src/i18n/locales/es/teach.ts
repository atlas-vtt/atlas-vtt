import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Leyendo de nuevo…',
  'teach.settled': { one: 'Todo claro ahora: {count} bloque de estadísticas encontrado.', other: 'Todo claro ahora: {count} bloques de estadísticas encontrados.' },
  'teach.failed': 'No se pudo volver a leer el libro, así que nada ha cambiado: {message}',
} satisfies Translation;
