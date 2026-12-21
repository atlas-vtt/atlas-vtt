import type { Translation } from '../../types';

/** A book's panel over the Atlas view, and the stash of panels put away. */
export const panel: Translation = {
  'panel.stashKey': 'Свернуть ({key})',
  'panel.closeKey': 'Закрыть ({key})',
  'panel.viewName': '{name} · {number}',
  'panel.full': 'На весь экран',
  'panel.float': 'Выйти из полноэкранного режима',
  'panel.stashed': 'Свёрнутые книги',
  'panel.stashCount': { one: '{count} свёрнутая книга', few: '{count} свёрнутые книги', many: '{count} свёрнутых книг', other: '{count} свёрнутой книги' },
  'panel.closeNamed': 'Закрыть «{name}»',
  'panel.showStashed': 'Развернуть книгу',
  'panel.failed': 'Не удалось показать книгу.',
  'panel.window': 'Открыть в новом окне',
  'panel.back': 'Назад в Atlas',
};
