import type { Translation } from '../../types';

export const fix = {
  'fix.pointHint': 'Arraste sobre as palavras de {field}. Esc cancela.',
  'fix.changed': { one: '{field}: alterado em {count} ficha.', other: '{field}: alterado em {count} fichas.' },
  'fix.here': '{field}: corrigido nesta ficha.',
  'fix.nothing': '{field}: nada mudou.',
  'fix.kept': { one: '{count} que você conferiu manteve o valor.', other: '{count} que você conferiu mantiveram o valor.' },
  'fix.changeToo': { one: 'Alterar também', other: 'Alterar essas também' },
  'fix.differ': { one: '{count} difere da sua correção em {name}.', other: '{count} diferem da sua correção em {name}.' },
  'fix.show': 'Mostrar',
  'fix.undo': 'Desfazer',
  'book.ready': 'Todos os campos conferidos. Pronto para importar.',
} satisfies Translation;
