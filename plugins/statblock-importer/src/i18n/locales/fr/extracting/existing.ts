import type { Translation } from '../../../types';

export const existing = {
  'existing.title': 'Déjà importé',
  'existing.statblocks': {
    one: '{count} des fiches que vous importez existe déjà dans {where} :',
    other: '{count} des fiches que vous importez existent déjà dans {where} :',
  },
  'existing.rootFolder': 'le coffre',
  'existing.hint': 'Remplacer les met à jour sur place : les lignes et propriétés que vous avez ajoutées restent, et les jetons gardent leur place sur les cartes et dans les rencontres.',
  'existing.replace': 'Remplacer',
  'existing.keepBoth': 'Garder les deux',
  'existing.skip': 'Ignorer',
} satisfies Translation;
