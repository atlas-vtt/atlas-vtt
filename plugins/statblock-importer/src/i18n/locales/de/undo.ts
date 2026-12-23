import type { Translation } from '../../types';

export const undo = {
  'undo.title': 'Import rückgängig machen?',
  'undo.notes': { one: '{count} Statblock-Notiz wird entfernt.', other: '{count} Statblock-Notizen werden entfernt.' },
  'undo.confirm': 'Import rückgängig machen',
  'undo.cancel': 'Abbrechen',
  'undo.failed': 'Der Import konnte nicht rückgängig gemacht werden: {message} Nichts wurde zurückgenommen. Versuche es erneut.',
} satisfies Translation;
