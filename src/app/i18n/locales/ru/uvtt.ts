import type { Translation } from '../../types';

export const uvtt: Translation = {
  'uvtt.importing': 'Импорт {file}…',
  'uvtt.couldNot': 'Не удалось импортировать {file}. {problem}',
  'uvtt.unreadableFile': 'Atlas не удалось прочитать файл. Попробуйте открыть его через окно выбора файла.',
  'uvtt.notMaps': {
    one: 'Atlas не может импортировать {files} как карту. Перетащите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.',
    few: 'Atlas не может импортировать {files} как карты. Перетащите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.',
    many: 'Atlas не может импортировать {files} как карты. Перетащите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.',
    other: 'Atlas не может импортировать {files} как карты. Перетащите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.',
  },
  'uvtt.openFailed': 'Не удалось открыть «{name}». Сцена лежит на вкладке «Сцены».',
  'uvtt.collectionGone': 'Коллекции больше нет. Выберите другую и попробуйте снова.',
  'uvtt.notMaps.touch': { one: '{files} — не карта, которую Atlas может импортировать. Выберите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.', few: '{files} — не карты, которые Atlas может импортировать. Выберите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.', many: '{files} — не карты, которые Atlas может импортировать. Выберите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.', other: '{files} — не карты, которые Atlas может импортировать. Выберите файл .dd2vtt, .uvtt или .df2vtt либо видео WebM или MP4.' },
};
