import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Encontrar as fichas deste livro',
  'reader.findStart.lede': 'O Atlas lê as páginas e lista cada ficha que encontrar, para você conferir e importar. Você pode continuar lendo enquanto isso.',
  'reader.findStart.start': 'Encontrar fichas',
  'reader.findStart.system': 'Sistema de jogo',
  'reader.findStart.choose': 'Escolha um sistema de jogo',
  'reader.findStart.systems': 'Sistemas de jogo',
  'reader.findStart.yourTemplates': 'Seus modelos',
  'reader.findStart.another': 'Outro sistema',
  'reader.findStart.scanOnly': 'Páginas escaneadas são lidas apenas para {template}.',
  'reader.noExtraction.title': 'Este livro é só para leitura',
  'reader.noExtraction.lede': 'O PDF dele não permite copiar o texto, então o Atlas não encontra fichas nele. Uma cópia sem essa restrição, vinda da editora, pode ser lida para fichas.',
  'reader.noExtraction.notice': '{file} não permite copiar o texto: ele abre para leitura, e o Atlas não encontra fichas nele.',
} satisfies Translation;
