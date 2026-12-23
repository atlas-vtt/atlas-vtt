import type { Translation } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const entry: Translation = {
  'entry.command': 'Импортировать статблоки из PDF…',
  'entry.startCommand': 'Показать книги со статблоками в Atlas VTT',
  'entry.ribbon': 'Показать книги со статблоками в Atlas VTT',
  'entry.fileMenu': 'Импортировать статблоки…',
  'entry.pill': 'Статблоки: {file} {percent}%',
  'entry.pillReview': 'Статблоки: {file} · проверка',
  'entry.pillMore': { one: '{pill} · ещё {count}', few: '{pill} · ещё {count}', many: '{pill} · ещё {count}', other: '{pill} · ещё {count}' },
  'entry.pillHint': 'Продолжить этот импорт',
};
