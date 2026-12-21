import type { Translation } from '../../../types';

export const existing = {
  'existing.title': 'Ya importado',
  'existing.statblocks': {
    one: '{count} de los bloques de estadísticas que estás importando ya existe en {where}:',
    other: '{count} de los bloques de estadísticas que estás importando ya existen en {where}:',
  },
  'existing.rootFolder': 'la bóveda',
  'existing.hint': 'Reemplazar los actualiza en su sitio: las líneas y propiedades que añadiste se conservan, y los tokens mantienen su lugar en los mapas y encuentros.',
  'existing.replace': 'Reemplazar',
  'existing.keepBoth': 'Conservar ambos',
  'existing.skip': 'Omitir',
} satisfies Translation;
