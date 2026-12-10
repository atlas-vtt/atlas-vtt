import type { Translation } from '../../types';

export const oneShot = {
  "oneShot.movement.label": "Перевести стандартные шаги движения",
  "oneShot.movement.question": "Перевести стандартные английские шаги движения Atlas на текущий язык?",
  "oneShot.movement.summary": "Найдено стандартных шагов: {found}. Переведено ({language}): {translated}.",
  "oneShot.vault.heading": "Разовый перевод",
  "oneShot.vault.label": "Перевести все поддерживаемые стандартные названия",
  "oneShot.vault.description": "Переводит английские названия состояний и шагов движения в сохранённых коллекциях и кампаниях.",
  "oneShot.vault.question": "Перевести стандартные состояния и шаги движения в этом хранилище на текущий язык?",
  "oneShot.vault.summary": "Найдено стандартных названий: {found}. Переведено ({language}): {translated}.",
  "oneShot.failed": "Не удалось сохранить перевод. Число затронутых мест: {count}. Подробнее в консоли.",
  "oneShot.conditions.label": "Перевести встроенные состояния",
  "oneShot.conditions.question": "Перевести стандартные английские состояния Atlas на текущий язык?",
  "oneShot.conditions.summary": "Найдено встроенных состояний: {found}. Переведено ({language}): {translated}.",
  "oneShot.confirm": "Перевести",
  "oneShot.unsupported": "Для текущего языка нет перевода Atlas.",
} satisfies Translation;
