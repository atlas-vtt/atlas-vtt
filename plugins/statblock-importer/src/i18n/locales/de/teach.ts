import type { Translation } from '../../types';

export const teach = {
  'teach.reading': 'Wird erneut gelesen…',
  'teach.settled': { one: 'Jetzt sicher: {count} Statblock gefunden.', other: 'Jetzt sicher: {count} Statblöcke gefunden.' },
  'teach.failed': 'Das Buch konnte nicht erneut gelesen werden, daher bleibt alles, wie es war: {message}',
} satisfies Translation;
