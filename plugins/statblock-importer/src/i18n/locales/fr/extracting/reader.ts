import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Trouver les fiches de ce livre',
  'reader.findStart.lede': 'Atlas lit les pages et recense chaque fiche trouvée pour que vous puissiez la vérifier et l\'importer. Vous pouvez continuer à lire pendant ce temps.',
  'reader.findStart.start': 'Trouver les fiches',
  'reader.findStart.system': 'Système de jeu',
  'reader.findStart.choose': 'Choisir un système de jeu',
  'reader.findStart.systems': 'Systèmes de jeu',
  'reader.findStart.yourTemplates': 'Vos modèles',
  'reader.findStart.another': 'Un autre système',
  'reader.findStart.scanOnly': 'Les pages numérisées ne sont lues que pour {template}.',
  'reader.noExtraction.title': 'Ce livre est réservé à la lecture',
  'reader.noExtraction.lede': 'Son PDF n\'autorise pas la copie du texte, Atlas ne peut donc pas y repérer de fiches. Un exemplaire sans cette restriction, fourni par son éditeur, peut être lu pour en extraire les fiches.',
  'reader.noExtraction.notice': '{file} n\'autorise pas la copie du texte : il s\'ouvre pour la lecture et Atlas n\'y repère aucune fiche.',
} satisfies Translation;
