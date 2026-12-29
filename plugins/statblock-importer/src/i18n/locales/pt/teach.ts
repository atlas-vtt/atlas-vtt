import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Lendo de novo…',
  'teach.settled': { one: 'Confiante agora: {count} ficha encontrada.', other: 'Confiante agora: {count} fichas encontradas.' },
  'teach.failed': 'Não foi possível ler o livro de novo, por isso nada mudou: {message}',
} satisfies Translation;
