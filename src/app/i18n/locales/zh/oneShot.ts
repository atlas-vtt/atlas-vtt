import type { Translation } from '../../types';

export const oneShot = {
  "oneShot.conditions.label": "翻译内置状态",
  "oneShot.conditions.question": "将 Atlas 的默认英文状态翻译成当前语言吗？",
  "oneShot.conditions.summary": "找到 {found} 项内置状态。已翻译为{language}：{translated} 项。",
  "oneShot.confirm": "翻译",
  "oneShot.unsupported": "Atlas 尚未提供当前语言的翻译。",
} satisfies Translation;
