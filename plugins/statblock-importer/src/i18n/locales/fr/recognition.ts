import type { Translation } from '../../types';

export const recognition = {
  'recognition.running': 'Lecture des pages numérisées… {done} sur {total}',
  'recognition.stopped': 'Pages numérisées lues : {done} sur {total}',
  'recognition.failed': 'Impossible de lire les pages numérisées : {message}',
  'recognition.stop': 'Arrêter',
  'recognition.goOn': 'Continuer',
} satisfies Translation;
