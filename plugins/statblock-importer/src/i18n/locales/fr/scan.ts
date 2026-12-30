import type { Translation } from '../../types';

export const scan = {
  'scan.unnamed': 'Fiche sans nom',
  'scan.opening': 'Ouverture de {file}…',
  'scan.page': 'Page {page} sur {total}',
  'scan.fit.lackMore': { one: '{count} de plus', other: '{count} de plus' },
  'scan.undo.hint': 'Les fichiers retirés partent à la corbeille. Ce que vous avez modifié depuis reste en place, tout comme le modèle.',
} satisfies Translation;
