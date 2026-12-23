import type { Translation } from '../../types';

export const tokens = {
  'tokens.command': 'Ouvrir un PDF comme livre…',
  'tokens.showBooks': 'Afficher les livres dans Atlas VTT',
  'tokens.fileMenu': 'Ouvrir comme livre',
  'tokens.untitled': 'Livre sans titre',
  'tokens.findPlaceholder': 'Page ou texte',
  'tokens.count': { one: '{count} jeton', other: '{count} jetons' },
  'tokens.sheet': 'Jetons {count}',
  'tokens.saved.pictures': 'Les jetons du livre',
  'tokens.saved.more': { one: '{count} jeton de plus', other: '{count} jetons de plus' },
  'tokens.saved.done': 'Terminé',
  'tokens.collectionHint': 'Chaque jeton rejoint cette collection de la bibliothèque d\'Atlas.',
  'tokens.folder': 'Dossier des images de jetons',
  'tokens.undo.hint': 'Les images retirées partent à la corbeille ; celles que vous avez modifiées depuis restent en place.',
  'tokens.undone': 'Import annulé.',
  'tokens.importing.title': 'Import des jetons',
  'tokens.undonePictures': { one: '{count} image retirée.', other: '{count} images retirées.' },
  'tokens.atlas.missing': 'Atlas VTT - Books fonctionne au sein d\'Atlas VTT. Installez ou activez Atlas VTT pour l\'utiliser.',
  'tokens.atlas.older': 'Cette version d\'Atlas VTT est trop ancienne pour Atlas VTT - Books. Mettez à jour Atlas VTT pour l\'utiliser.',
  'tokens.atlas.newer': 'Cette version d\'Atlas VTT est plus récente que ce qu\'Atlas VTT - Books prend en charge. Mettez à jour Atlas VTT - Books pour l\'utiliser.',
} satisfies Translation;
