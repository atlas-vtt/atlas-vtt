import type { Translation } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const reader: Translation = {
  'reader.findStart.title': 'Найти статблоки в этой книге',
  'reader.findStart.lede': 'Atlas прочитает страницы и соберёт список всех найденных статблоков для проверки и импорта. Пока идёт чтение, книгу можно спокойно листать.',
  'reader.findStart.start': 'Найти статблоки',
  'reader.findStart.system': 'Игровая система',
  'reader.findStart.choose': 'Выберите игровую систему',
  'reader.findStart.systems': 'Игровые системы',
  'reader.findStart.yourTemplates': 'Ваши шаблоны',
  'reader.findStart.another': 'Другая система',
  'reader.findStart.scanOnly': 'Отсканированные страницы считываются только для шаблона {template}.',
  'reader.noExtraction.title': 'Эта книга только для чтения',
  'reader.noExtraction.lede': 'В этом PDF запрещено копирование текста, поэтому Atlas не может найти в нём статблоки. Копия без такого ограничения от издателя подойдёт для извлечения статблоков.',
  'reader.noExtraction.notice': 'В {file} запрещено копирование текста: книга открыта для чтения, но Atlas не будет искать в ней статблоки.',
};
