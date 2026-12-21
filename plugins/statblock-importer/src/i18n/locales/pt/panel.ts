import type { Translation } from '../../types';

export const panel = {
  'panel.stashKey': 'Guardar ({key})',
  'panel.closeKey': 'Fechar ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Tela cheia',
  'panel.float': 'Sair da tela cheia',
  'panel.stashed': 'Livros guardados',
  'panel.stashCount': { one: '{count} livro guardado', other: '{count} livros guardados' },
  'panel.closeNamed': 'Fechar {name}',
  'panel.showStashed': 'Traz o livro de volta',
  'panel.failed': 'Não foi possível mostrar o livro.',
  'panel.window': 'Abrir em nova janela',
  'panel.back': 'Voltar ao Atlas',
} satisfies Translation;
