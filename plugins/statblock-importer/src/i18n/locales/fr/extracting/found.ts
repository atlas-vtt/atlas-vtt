import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Lecture de la page {done} sur {total}',
  'found.stop': 'Arrêter la lecture',
  'found.pagesSkipped': { one: '{count} page n\'a pas pu être lue et a été ignorée : {pages}.', other: '{count} pages n\'ont pas pu être lues et ont été ignorées : {pages}.' },
  'found.zero': { one: 'Aucune fiche trouvée sur {count} page.', other: 'Aucune fiche trouvée sur {count} pages.' },
  'found.failed': 'La lecture s\'est arrêtée : {message}',
  'found.tryAgain': 'Réessayer',
  'found.chooseAnother': 'Choisir un autre PDF',
} satisfies Translation;
