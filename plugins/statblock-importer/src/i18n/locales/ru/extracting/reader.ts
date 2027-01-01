import type { Translation } from '../../../types';

/** Texts of this topic that only a build extracting statblocks shows. */
export const reader: Translation = {
  'reader.findStart.title': 'Подготовить эту отсканированную книгу',
  'reader.findStart.lede': 'Её страницы — изображения, поэтому сначала Atlas должен их прочитать. Это может занять несколько минут, а книгу тем временем можно листать. Затем вы обводите рамкой каждый нужный статблок.',
  'reader.findStart.start': 'Подготовить книгу',
  'reader.findStart.system': 'Игровая система',
  'reader.findStart.choose': 'Выберите игровую систему',
  'reader.findStart.systems': 'Игровые системы',
  'reader.findStart.yourTemplates': 'Ваши шаблоны',
  'reader.findStart.another': 'Другая система',
  'reader.findStart.scanOnly': 'Отсканированные страницы считываются только для шаблона {template}.',
  'reader.noExtraction.title': 'Эта книга только для чтения',
  'reader.noExtraction.lede': 'В этом PDF запрещено копирование текста, поэтому Atlas не может прочитать из него статблоки. Копия без такого ограничения от издателя подойдёт для извлечения статблоков.',
  'reader.noExtraction.notice': 'В {file} запрещено копирование текста: книга открыта для чтения, но Atlas не может прочитать из неё статблоки.',
};
