import type { Translation } from '../../../types';

export const existing = {
  'existing.title': 'Bereits importiert',
  'existing.statblocks': {
    one: '{count} der Statblöcke, die du importierst, ist bereits in {where} vorhanden:',
    other: '{count} der Statblöcke, die du importierst, sind bereits in {where} vorhanden:',
  },
  'existing.rootFolder': 'dem Tresor',
  'existing.hint': 'Ersetzen aktualisiert sie an Ort und Stelle: Zeilen und Eigenschaften, die du hinzugefügt hast, bleiben erhalten, und Tokens behalten ihren Platz auf Karten und in Encountern.',
  'existing.replace': 'Ersetzen',
  'existing.keepBoth': 'Beide behalten',
  'existing.skip': 'Überspringen',
} satisfies Translation;
