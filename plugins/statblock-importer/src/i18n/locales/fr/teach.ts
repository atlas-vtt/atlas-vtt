import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Nouvelle lecture…',
  'teach.boxHint': 'Tracez un cadre autour d\'une fiche entière, ou utilisez Shift+glisser pour ses parties puis appuyez sur Esc une fois terminé.',
  'teach.adjustHint': 'Déplacez le cadre de la fiche. Shift+glisser ajoute une partie. Esc pour annuler.',
  'teach.settled': { one: 'Repérage assuré : {count} fiche trouvée.', other: 'Repérage assuré : {count} fiches trouvées.' },
  'teach.failed': 'Impossible de relire le livre : {message}',
} satisfies Translation;
