import type { Translation } from '../../types';

export const tokens = {
  'tokens.command': 'PDF als Buch öffnen…',
  'tokens.showBooks': 'Bücher in Atlas VTT zeigen',
  'tokens.fileMenu': 'Als Buch öffnen',
  'tokens.untitled': 'Unbenanntes Buch',
  'tokens.findPlaceholder': 'Seite oder Text',
  'tokens.count': { one: '{count} Token', other: '{count} Tokens' },
  'tokens.sheet': 'Tokens {count}',
  'tokens.saved.pictures': 'Die Tokens des Buchs',
  'tokens.saved.more': { one: '{count} weiteres Token', other: '{count} weitere Tokens' },
  'tokens.saved.done': 'Fertig',
  'tokens.collectionHint': 'Jedes Token landet in dieser Sammlung der Atlas-Bibliothek.',
  'tokens.folder': 'Ordner für die Token-Bilder',
  'tokens.undo.hint': 'Entfernte Bilder wandern in den Papierkorb; alle, die du seitdem geändert hast, bleiben erhalten.',
  'tokens.undone': 'Import rückgängig gemacht.',
  'tokens.importing.title': 'Tokens werden importiert',
  'tokens.undonePictures': { one: '{count} Bild entfernt.', other: '{count} Bilder entfernt.' },
  'tokens.atlas.missing': 'Atlas VTT - Books läuft in Atlas VTT. Installiere oder aktiviere Atlas VTT, um es zu nutzen.',
  'tokens.atlas.older': 'Diese Version von Atlas VTT ist zu alt für Atlas VTT - Books. Aktualisiere Atlas VTT, um es zu nutzen.',
  'tokens.atlas.newer': 'Diese Version von Atlas VTT ist neuer als die, die Atlas VTT - Books kennt. Aktualisiere Atlas VTT - Books, um es zu nutzen.',
} satisfies Translation;
