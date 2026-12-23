import type { Translation } from '../../types';

export const fix = {
  'fix.pointHint': 'Glissez sur les mots de {field}. Esc pour annuler.',
  'fix.changed': { one: '{field} : modifié dans {count} fiche.', other: '{field} : modifié dans {count} fiches.' },
  'fix.here': '{field} : corrigé dans cette fiche.',
  'fix.nothing': '{field} : aucun changement.',
  'fix.kept': { one: '{count} fiche déjà vérifiée a gardé sa valeur.', other: '{count} fiches déjà vérifiées ont gardé leur valeur.' },
  'fix.changeToo': { one: 'La modifier aussi', other: 'Les modifier aussi' },
  'fix.differ': { one: '{count} fiche diffère de votre correction sur {name}.', other: '{count} fiches diffèrent de votre correction sur {name}.' },
  'fix.show': 'Afficher',
  'fix.undo': 'Annuler',
  'book.ready': 'Tous les champs sont vérifiés. Prêt à importer.',
} satisfies Translation;
