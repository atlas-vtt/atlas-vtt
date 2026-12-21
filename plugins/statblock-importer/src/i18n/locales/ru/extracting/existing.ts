import type { Translation } from '../../../types';

export const existing: Translation = {
  'existing.title': 'Уже импортировано',
  'existing.statblocks': {
    one: '{count} из импортируемых статблоков уже есть в {where}:',
    few: '{count} из импортируемых статблоков уже есть в {where}:',
    many: '{count} из импортируемых статблоков уже есть в {where}:',
    other: '{count} из импортируемых статблоков уже есть в {where}:',
  },
  'existing.rootFolder': 'хранилище',
  'existing.hint': '«Заменить» обновит их на месте: добавленные вами строки и свойства останутся, а токены сохранят свои места на картах и в столкновениях.',
  'existing.replace': 'Заменить',
  'existing.keepBoth': 'Оставить оба',
  'existing.skip': 'Пропустить',
};
