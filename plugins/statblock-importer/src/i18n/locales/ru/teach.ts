import type { Translation } from '../../types';

/** Teaching a book with text by boxing its statblocks: the bar, the question by a statblock, the hints. */
export const teach: Translation = {
  'teach.reading': 'Повторное чтение…',
  'teach.boxHint': 'Обведите статблок целиком или выделите его части с Shift, затем нажмите Escape.',
  'teach.adjustHint': 'Перетяните рамку статблока. Shift + перетаскивание добавляет часть. Escape — отмена.',
  'teach.settled': { one: 'Уверенно распознано: найден {count} статблок.', few: 'Уверенно распознано: найдено {count} статблока.', many: 'Уверенно распознано: найдено {count} статблоков.', other: 'Уверенно распознано: найдено {count} статблока.' },
  'teach.failed': 'Не удалось прочитать книгу заново: {message}',
};
