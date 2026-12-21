import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Wird erneut gelesen…',
  'teach.boxHint': 'Ziehe einen Rahmen um einen ganzen Statblock, oder mit Shift+Ziehen um seine Teile, und drücke Esc, wenn du fertig bist.',
  'teach.adjustHint': 'Ziehe den Rahmen des Statblocks. Shift+Ziehen fügt einen Teil hinzu. Esc bricht ab.',
  'teach.settled': { one: 'Jetzt sicher: {count} Statblock gefunden.', other: 'Jetzt sicher: {count} Statblöcke gefunden.' },
  'teach.failed': 'Das Buch konnte nicht erneut gelesen werden: {message}',
} satisfies Translation;
