import type { Translation } from '../../types';

export const scan = {
  'scan.unnamed': 'Bloque de estadísticas sin nombre',
  'scan.opening': 'Abriendo {file}…',
  'scan.page': 'Página {page} de {total}',
  'scan.fit.lackMore': { one: '{count} más', other: '{count} más' },
  'scan.undo.hint': 'Los archivos eliminados van a la papelera. Los archivos que cambiaste desde entonces se conservan, y también la plantilla.',
} satisfies Translation;
