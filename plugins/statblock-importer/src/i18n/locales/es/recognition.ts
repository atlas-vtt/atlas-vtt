import type { Translation } from '../../types';

export const recognition = {
  'recognition.running': 'Leyendo páginas escaneadas… {done} de {total}',
  'recognition.stopped': 'Páginas escaneadas leídas: {done} de {total}',
  'recognition.failed': 'No se pudieron leer las páginas escaneadas: {message}',
  'recognition.stop': 'Detener',
  'recognition.goOn': 'Continuar',
} satisfies Translation;
