import type { Translation } from '../../types';

export const recognition = {
  'recognition.running': 'Lendo páginas escaneadas… {done} de {total}',
  'recognition.stopped': 'Páginas escaneadas lidas: {done} de {total}',
  'recognition.failed': 'Não foi possível ler as páginas escaneadas: {message}',
  'recognition.stop': 'Parar',
  'recognition.goOn': 'Continuar',
} satisfies Translation;
