import type { Translation } from '../../../types';

export const found = {
  'found.reading': 'Lendo página {done} de {total}',
  'found.stop': 'Parar leitura',
  'found.pagesSkipped': { one: 'Não foi possível ler {count} página, que foi pulada: {pages}.', other: 'Não foi possível ler {count} páginas, que foram puladas: {pages}.' },
  'found.zero': { one: 'Nenhuma ficha encontrada em {count} página.', other: 'Nenhuma ficha encontrada em {count} páginas.' },
  'found.failed': 'A leitura parou: {message}',
  'found.tryAgain': 'Tentar de novo',
  'found.chooseAnother': 'Escolher outro PDF',
} satisfies Translation;
