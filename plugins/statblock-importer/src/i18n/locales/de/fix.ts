import type { Translation } from '../../types';

export const fix = {
  'fix.pointHint': 'Ziehe über die Wörter für {field}. Esc bricht ab.',
  'fix.changed': { one: '{field}: in {count} Statblock geändert.', other: '{field}: in {count} Statblöcken geändert.' },
  'fix.here': '{field}: in diesem Statblock korrigiert.',
  'fix.nothing': '{field}: nichts geändert.',
  'fix.kept': { one: '{count} bereits geprüfter Wert blieb unverändert.', other: '{count} bereits geprüfte Werte blieben unverändert.' },
  'fix.changeToo': { one: 'Ebenfalls ändern', other: 'Alle ebenfalls ändern' },
  'fix.differ': { one: '{count} weicht von deiner Korrektur bei {name} ab.', other: '{count} weichen von deiner Korrektur bei {name} ab.' },
  'fix.show': 'Zeigen',
  'fix.undo': 'Rückgängig',
  'book.ready': 'Jedes Feld geprüft. Bereit zum Importieren.',
} satisfies Translation;
