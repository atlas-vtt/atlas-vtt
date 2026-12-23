import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Lendo de novo…',
  'teach.boxHint': 'Arraste uma caixa em volta de uma ficha inteira, ou use Shift+arrastar nas partes dela e pressione Esc ao terminar.',
  'teach.adjustHint': 'Arraste a caixa da ficha. Shift+arrastar adiciona uma parte. Esc cancela.',
  'teach.settled': { one: 'Confiante agora: {count} ficha encontrada.', other: 'Confiante agora: {count} fichas encontradas.' },
  'teach.failed': 'Não foi possível ler o livro de novo: {message}',
} satisfies Translation;
