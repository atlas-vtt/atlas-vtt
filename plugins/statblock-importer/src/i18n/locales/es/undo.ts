import type { Translation } from '../../types';

export const undo = {
  'undo.title': '¿Deshacer importación?',
  'undo.notes': { one: 'Se elimina {count} nota de bloque de estadísticas.', other: 'Se eliminan {count} notas de bloques de estadísticas.' },
  'undo.confirm': 'Deshacer importación',
  'undo.cancel': 'Cancelar',
  'undo.failed': 'No se pudo deshacer la importación: {message} No se revirtió nada. Inténtalo de nuevo.',
} satisfies Translation;
