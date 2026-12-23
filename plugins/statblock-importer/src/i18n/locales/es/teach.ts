import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Leyendo de nuevo…',
  'teach.boxHint': 'Traza un recuadro alrededor de un bloque de estadísticas completo, o usa Shift+arrastrar para sus partes y pulsa Escape al terminar.',
  'teach.adjustHint': 'Arrastra el recuadro del bloque de estadísticas. Shift+arrastrar añade una parte. Escape cancela.',
  'teach.settled': { one: 'Todo claro ahora: {count} bloque de estadísticas encontrado.', other: 'Todo claro ahora: {count} bloques de estadísticas encontrados.' },
  'teach.failed': 'No se pudo volver a leer el libro: {message}',
} satisfies Translation;
