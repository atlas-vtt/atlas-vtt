import type { Translation } from '../../types';

export const panel = {
  'panel.stashKey': 'Ablegen ({key})',
  'panel.closeKey': 'Schließen ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'Vollbild',
  'panel.float': 'Vollbild beenden',
  'panel.stashed': 'Abgelegte Bücher',
  'panel.stashCount': { one: '{count} abgelegtes Buch', other: '{count} abgelegte Bücher' },
  'panel.closeNamed': '{name} schließen',
  'panel.showStashed': 'Holt das Buch zurück',
  'panel.failed': 'Das Buch konnte nicht angezeigt werden.',
  'panel.window': 'In neuem Fenster öffnen',
  'panel.back': 'Zurück zu Atlas',
} satisfies Translation;
