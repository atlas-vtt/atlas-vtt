import type { Translation } from '../../types';

export const tokens = {
  'tokens.command': 'Abrir un PDF como libro…',
  'tokens.showBooks': 'Mostrar libros en Atlas VTT',
  'tokens.fileMenu': 'Abrir como libro',
  'tokens.untitled': 'Libro sin título',
  'tokens.findPlaceholder': 'Página o texto',
  'tokens.count': { one: '{count} token', other: '{count} tokens' },
  'tokens.sheet': 'Tokens {count}',
  'tokens.saved.pictures': 'Los tokens del libro',
  'tokens.saved.more': { one: '{count} token más', other: '{count} tokens más' },
  'tokens.saved.done': 'Hecho',
  'tokens.collectionHint': 'Cada token va a esta colección de la biblioteca de Atlas.',
  'tokens.folder': 'Carpeta para las imágenes de tokens',
  'tokens.undo.hint': 'Las imágenes eliminadas van a la papelera; las que cambiaste desde entonces se conservan.',
  'tokens.undone': 'Importación deshecha.',
  'tokens.importing.title': 'Importando tokens',
  'tokens.undonePictures': { one: 'Se eliminó {count} imagen.', other: 'Se eliminaron {count} imágenes.' },
  'tokens.atlas.missing': 'Atlas VTT - Books funciona dentro de Atlas VTT. Instala o activa Atlas VTT para usarlo.',
  'tokens.atlas.older': 'Esta versión de Atlas VTT es demasiado antigua para Atlas VTT - Books. Actualiza Atlas VTT para usarlo.',
  'tokens.atlas.newer': 'Esta versión de Atlas VTT es más nueva de lo que Atlas VTT - Books admite. Actualiza Atlas VTT - Books para usarlo.',
} satisfies Translation;
