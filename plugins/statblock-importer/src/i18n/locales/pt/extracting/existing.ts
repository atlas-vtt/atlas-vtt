import type { Translation } from '../../../types';

export const existing = {
  'existing.title': 'Já importadas',
  'existing.statblocks': {
    one: '{count} das fichas que você está importando já existe em {where}:',
    other: '{count} das fichas que você está importando já existem em {where}:',
  },
  'existing.rootFolder': 'seu cofre',
  'existing.hint': 'Substituir atualiza no lugar: linhas e propriedades que você adicionou são mantidas, e os tokens continuam no lugar em mapas e encontros.',
  'existing.replace': 'Substituir',
  'existing.keepBoth': 'Manter ambas',
  'existing.skip': 'Pular',
} satisfies Translation;
