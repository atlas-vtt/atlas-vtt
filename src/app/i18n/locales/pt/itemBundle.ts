import type { Translation } from '../../types';

export const itemBundle: Translation = {
  'itemBundle.notItem': 'Este arquivo não é uma exportação do Atlas.',
  'itemBundle.tooNew': 'Este arquivo foi exportado por uma versão mais nova do Atlas. Atualize o Atlas para importá-lo.',
  'itemBundle.damaged': 'Este arquivo está danificado.',
  'itemBundle.unsafe': 'Este arquivo contém um arquivo que o Atlas não vai gravar: {path}',
  'itemBundle.builtIn': 'O que vem integrado no Atlas já está em todo cofre, então não é compartilhado.',
  'itemBundle.missing': 'Isto não está mais no seu cofre.',
  'itemBundle.unreadable': 'Não foi possível ler este modelo.',
  'itemBundle.newerTemplate': 'O modelo “{name}” está marcado como feito com uma versão mais nova do Atlas, então não é compartilhado. Atualize o Atlas ou volte "version" para {version} no arquivo dele.',
  'itemBundle.exported': '{name} salvo como {file}.',
  'itemBundle.exportFailed': 'Falha na exportação: {reason}',
};
