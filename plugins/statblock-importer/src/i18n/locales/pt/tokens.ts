import type { Translation } from '../../types';

export const tokens = {
  'tokens.command': 'Abrir um PDF como livro…',
  'tokens.showBooks': 'Mostrar livros no Atlas VTT',
  'tokens.fileMenu': 'Abrir como livro',
  'tokens.untitled': 'Livro sem título',
  'tokens.findPlaceholder': 'Página ou texto',
  'tokens.count': { one: '{count} token', other: '{count} tokens' },
  'tokens.sheet': 'Tokens {count}',
  'tokens.saved.pictures': 'Os tokens do livro',
  'tokens.saved.more': { one: 'mais {count} token', other: 'mais {count} tokens' },
  'tokens.saved.done': 'Concluído',
  'tokens.collectionHint': 'Cada token vai para esta coleção da biblioteca do Atlas.',
  'tokens.folder': 'Pasta para as imagens dos tokens',
  'tokens.undo.hint': 'As imagens removidas vão para a lixeira; as que você editou depois continuam.',
  'tokens.undone': 'Importação desfeita.',
  'tokens.importing.title': 'Importando tokens',
  'tokens.undonePictures': { one: '{count} imagem removida.', other: '{count} imagens removidas.' },
  'tokens.atlas.missing': 'O Atlas VTT - Books funciona dentro do Atlas VTT. Instale ou ative o Atlas VTT para usá-lo.',
  'tokens.atlas.older': 'Esta versão do Atlas VTT é antiga demais para o Atlas VTT - Books. Atualize o Atlas VTT para usá-lo.',
  'tokens.atlas.newer': 'Esta versão do Atlas VTT é mais recente do que o Atlas VTT - Books suporta. Atualize o Atlas VTT - Books para usá-lo.',
} satisfies Translation;
