import type { Translation } from '../../types';

export const panel = {
  'panel.stashKey': 'Metti da parte ({key})',
  'panel.closeKey': 'Chiudi ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Schermo intero',
  'panel.float': 'Esci da schermo intero',
  'panel.stashed': 'Libri messi da parte',
  'panel.stashCount': { one: '{count} libro messo da parte', other: '{count} libri messi da parte' },
  'panel.closeNamed': 'Chiudi {name}',
  'panel.showStashed': 'Riporta il libro in primo piano',
  'panel.failed': 'Impossibile mostrare il libro.',
  'panel.window': 'Apri in una nuova finestra',
  'panel.back': 'Torna ad Atlas',
} satisfies Translation;
