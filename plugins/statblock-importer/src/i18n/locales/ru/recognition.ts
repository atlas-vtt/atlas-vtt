import type { Translation } from '../../types';

/** Our recogniser reading a scanned book's pages in the background, which teaching the book reads. */
export const recognition: Translation = {
  'recognition.running': 'Чтение отсканированных страниц… {done} из {total}',
  'recognition.stopped': 'Прочитано отсканированных страниц: {done} из {total}',
  'recognition.failed': 'Не удалось прочитать отсканированные страницы: {message}',
  'recognition.stop': 'Остановить',
  'recognition.goOn': 'Продолжить',
};
