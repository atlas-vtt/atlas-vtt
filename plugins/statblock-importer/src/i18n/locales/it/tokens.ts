import type { Translation } from '../../types';

export const tokens = {
  'tokens.command': 'Apri un PDF come libro…',
  'tokens.showBooks': 'Mostra i libri in Atlas VTT',
  'tokens.fileMenu': 'Apri come libro',
  'tokens.untitled': 'Libro senza titolo',
  'tokens.findPlaceholder': 'Pagina o testo',
  'tokens.count': { one: '{count} token', other: '{count} token' },
  'tokens.sheet': 'Token {count}',
  'tokens.saved.pictures': 'I token del libro',
  'tokens.saved.more': { one: '{count} altro token', other: 'altri {count} token' },
  'tokens.saved.done': 'Fatto',
  'tokens.collectionHint': 'Ogni token va in questa collezione della libreria di Atlas.',
  'tokens.folder': 'Cartella per le immagini dei token',
  'tokens.undo.hint': 'Le immagini rimosse vanno nel cestino; quelle che hai modificato nel frattempo restano.',
  'tokens.undone': 'Importazione annullata.',
  'tokens.importing.title': 'Importazione dei token',
  'tokens.undonePictures': { one: 'Rimossa {count} immagine.', other: 'Rimosse {count} immagini.' },
  'tokens.atlas.missing': 'Atlas VTT - Books funziona all’interno di Atlas VTT. Installa o attiva Atlas VTT per usarlo.',
  'tokens.atlas.older': 'Questa versione di Atlas VTT è troppo vecchia per Atlas VTT - Books. Aggiorna Atlas VTT per usarlo.',
  'tokens.atlas.newer': 'Questa versione di Atlas VTT è più recente di quella supportata da Atlas VTT - Books. Aggiorna Atlas VTT - Books per usarlo.',
} satisfies Translation;
