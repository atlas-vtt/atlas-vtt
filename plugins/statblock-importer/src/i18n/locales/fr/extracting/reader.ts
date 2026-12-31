import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Préparer ce livre numérisé',
  'reader.findStart.lede': 'Ses pages sont des images, Atlas doit donc d’abord les lire. Cela peut prendre plusieurs minutes, et vous pouvez continuer à lire pendant ce temps. Ensuite, vous tracez un cadre autour de chaque fiche voulue.',
  'reader.findStart.start': 'Préparer le livre',
  'reader.findStart.system': 'Système de jeu',
  'reader.findStart.choose': 'Choisir un système de jeu',
  'reader.findStart.systems': 'Systèmes de jeu',
  'reader.findStart.yourTemplates': 'Vos modèles',
  'reader.findStart.another': 'Un autre système',
  'reader.findStart.scanOnly': 'Les pages numérisées ne sont lues que pour {template}.',
  'reader.noExtraction.title': 'Ce livre est réservé à la lecture',
  'reader.noExtraction.lede': 'Son PDF n\'autorise pas la copie du texte, Atlas ne peut donc pas y lire de fiches. Un exemplaire sans cette restriction, fourni par son éditeur, peut être lu pour en extraire les fiches.',
  'reader.noExtraction.notice': '{file} n\'autorise pas la copie du texte : il s\'ouvre pour la lecture et Atlas ne peut pas y lire de fiches.',
} satisfies Translation;
