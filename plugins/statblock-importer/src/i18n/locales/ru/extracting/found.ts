import type { Translation } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const found: Translation = {
  'found.reading': 'Чтение страницы {done} из {total}',
  'found.stop': 'Остановить чтение',
  'found.pagesSkipped': { one: 'Не удалось прочитать {count} страницу — она пропущена: {pages}.', few: 'Не удалось прочитать {count} страницы — они пропущены: {pages}.', many: 'Не удалось прочитать {count} страниц — они пропущены: {pages}.', other: 'Не удалось прочитать {count} страницы — они пропущены: {pages}.' },
  'found.failed': 'Чтение остановлено: {message}',
  'found.tryAgain': 'Попробовать снова',
};
