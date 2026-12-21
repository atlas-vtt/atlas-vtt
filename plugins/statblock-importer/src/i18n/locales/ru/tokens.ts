import type { Translation } from '../../types';

/**
 * The texts of a build that reads books and makes tokens, and extracts no statblocks, where the whole plugin's would
 * speak of extracting them.
 */
export const tokens: Translation = {
  'tokens.command': 'Открыть PDF как книгу…',
  'tokens.showBooks': 'Показать книги в Atlas VTT',
  'tokens.fileMenu': 'Открыть как книгу',
  'tokens.untitled': 'Книга без названия',
  'tokens.findPlaceholder': 'Страница или текст',
  'tokens.count': { one: '{count} токен', few: '{count} токена', many: '{count} токенов', other: '{count} токена' },
  'tokens.sheet': 'Токены ({count})',
  'tokens.saved.pictures': 'Токены из книги',
  'tokens.saved.more': { one: 'ещё {count} токен', few: 'ещё {count} токена', many: 'ещё {count} токенов', other: 'ещё {count} токена' },
  'tokens.saved.done': 'Готово',
  'tokens.collectionHint': 'Все токены попадут в эту коллекцию библиотеки Atlas.',
  'tokens.folder': 'Папка для изображений токенов',
  'tokens.undo.hint': 'Удалённые изображения попадут в корзину; изменённые вами позже останутся.',
  'tokens.undone': 'Импорт отменён.',
  'tokens.importing.title': 'Импорт токенов',
  'tokens.undonePictures': { one: 'Удалено {count} изображение.', few: 'Удалено {count} изображения.', many: 'Удалено {count} изображений.', other: 'Удалено {count} изображения.' },
  'tokens.atlas.missing': 'Atlas VTT - Books работает внутри Atlas VTT. Установите или включите Atlas VTT, чтобы им пользоваться.',
  'tokens.atlas.older': 'Эта версия Atlas VTT слишком стара для Atlas VTT - Books. Обновите Atlas VTT.',
  'tokens.atlas.newer': 'Эта версия Atlas VTT новее, чем поддерживает Atlas VTT - Books. Обновите Atlas VTT - Books.',
};
