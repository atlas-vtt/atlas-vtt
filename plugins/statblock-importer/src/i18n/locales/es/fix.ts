import type { Translation } from '../../types';

export const fix = {
  'fix.pointHint': 'Arrastra sobre las palabras de {field}. Escape cancela.',
  'fix.changed': { one: '{field}: cambiado en {count} bloque de estadísticas.', other: '{field}: cambiado en {count} bloques de estadísticas.' },
  'fix.here': '{field}: corregido en este bloque de estadísticas.',
  'fix.nothing': '{field}: nada cambió.',
  'fix.kept': { one: '{count} que revisaste conservó su valor.', other: '{count} que revisaste conservaron su valor.' },
  'fix.changeToo': { one: 'Cambiarlo también', other: 'Cambiarlos también' },
  'fix.differ': { one: '{count} difiere de tu corrección en {name}.', other: '{count} difieren de tu corrección en {name}.' },
  'fix.show': 'Mostrar',
  'fix.undo': 'Deshacer',
  'book.ready': 'Todos los campos revisados. Listo para importar.',
} satisfies Translation;
