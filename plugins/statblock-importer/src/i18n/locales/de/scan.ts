import type { Translation } from '../../types';

export const scan = {
  'scan.unnamed': 'Unbenannter Statblock',
  'scan.opening': '{file} wird geöffnet…',
  'scan.page': 'Seite {page} von {total}',
  'scan.fit.lackMore': { one: '{count} weiteres', other: '{count} weitere' },
  'scan.undo.hint': 'Entfernte Dateien wandern in den Papierkorb. Was du seitdem geändert hast, bleibt erhalten – ebenso die Vorlage.',
} satisfies Translation;
