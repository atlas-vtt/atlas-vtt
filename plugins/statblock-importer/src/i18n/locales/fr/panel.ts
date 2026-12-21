import type { Translation } from '../../types';

export const panel = {
  'panel.stashKey': 'Ranger ({key})',
  'panel.closeKey': 'Fermer ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Plein écran',
  'panel.float': 'Quitter le plein écran',
  'panel.stashed': 'Livres rangés',
  'panel.stashCount': { one: '{count} livre rangé', other: '{count} livres rangés' },
  'panel.closeNamed': 'Fermer {name}',
  'panel.showStashed': 'Affiche de nouveau le livre',
  'panel.failed': 'Impossible d\'afficher le livre.',
  'panel.window': 'Ouvrir dans une nouvelle fenêtre',
  'panel.back': 'Retour à Atlas',
} satisfies Translation;
