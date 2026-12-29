import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Nouvelle lecture…',
  'teach.settled': { one: 'Repérage assuré : {count} fiche trouvée.', other: 'Repérage assuré : {count} fiches trouvées.' },
  'teach.failed': 'Impossible de relire le livre, rien n’a donc été modifié : {message}',
} satisfies Translation;
