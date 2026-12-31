import type { Translation } from '../../../types';

export const reader = {
  'reader.findStart.title': 'Preparar este livro digitalizado',
  'reader.findStart.lede': 'As páginas dele são imagens, então o Atlas precisa lê-las primeiro. Isso pode levar vários minutos, e você pode continuar lendo enquanto isso. Depois você traça uma caixa em volta de cada ficha que quiser.',
  'reader.findStart.start': 'Preparar livro',
  'reader.findStart.system': 'Sistema de jogo',
  'reader.findStart.choose': 'Escolha um sistema de jogo',
  'reader.findStart.systems': 'Sistemas de jogo',
  'reader.findStart.yourTemplates': 'Seus modelos',
  'reader.findStart.another': 'Outro sistema',
  'reader.findStart.scanOnly': 'Páginas escaneadas são lidas apenas para {template}.',
  'reader.noExtraction.title': 'Este livro é só para leitura',
  'reader.noExtraction.lede': 'O PDF dele não permite copiar o texto, então o Atlas não consegue ler fichas dele. Uma cópia sem essa restrição, vinda da editora, pode ser lida para fichas.',
  'reader.noExtraction.notice': '{file} não permite copiar o texto: ele abre para leitura, e o Atlas não consegue ler fichas dele.',
} satisfies Translation;
