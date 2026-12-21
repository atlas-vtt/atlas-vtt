import type { Translation } from '../../types';

export const undo = {
  'undo.title': 'Desfazer importação?',
  'undo.notes': { one: '{count} nota de ficha é removida.', other: '{count} notas de ficha são removidas.' },
  'undo.confirm': 'Desfazer importação',
  'undo.cancel': 'Cancelar',
  'undo.failed': 'Não foi possível desfazer a importação: {message} Nada foi revertido. Tente de novo.',
} satisfies Translation;
