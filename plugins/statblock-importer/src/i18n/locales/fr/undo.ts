import type { Translation } from '../../types';

export const undo = {
  'undo.title': 'Annuler l\'import ?',
  'undo.notes': { one: '{count} note de fiche est retirée.', other: '{count} notes de fiches sont retirées.' },
  'undo.confirm': 'Annuler l\'import',
  'undo.cancel': 'Annuler',
  'undo.failed': 'Impossible d\'annuler l\'import : {message} Rien n\'a été annulé. Réessayez.',
} satisfies Translation;
