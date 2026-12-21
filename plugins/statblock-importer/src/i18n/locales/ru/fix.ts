import type { Translation } from '../../types';

/** Checking and fixing a book's values: the question about a value, pointing at its words, the line over a fix's spread, the fixes. */
export const fix: Translation = {
  'fix.pointHint': 'Проведите по словам поля «{field}». Escape — отмена.',
  'fix.changed': { one: '{field}: изменено в {count} статблоке.', few: '{field}: изменено в {count} статблоках.', many: '{field}: изменено в {count} статблоках.', other: '{field}: изменено в {count} статблоках.' },
  'fix.here': '{field}: исправлено в этом статблоке.',
  'fix.nothing': '{field}: ничего не изменилось.',
  'fix.kept': { one: '{count} проверенный вами сохранил своё значение.', few: '{count} проверенных вами сохранили свои значения.', many: '{count} проверенных вами сохранили свои значения.', other: '{count} проверенного вами сохранило своё значение.' },
  'fix.changeToo': { one: 'Изменить его тоже', few: 'Изменить их тоже', many: 'Изменить их тоже', other: 'Изменить их тоже' },
  'fix.differ': { one: '{count} отличается от вашей правки в «{name}».', few: '{count} отличаются от вашей правки в «{name}».', many: '{count} отличаются от вашей правки в «{name}».', other: '{count} отличается от вашей правки в «{name}».' },
  'fix.show': 'Показать',
  'fix.undo': 'Отменить',
  'book.ready': 'Все поля проверены. Готово к импорту.',
};
