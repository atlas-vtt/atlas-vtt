import type { Translation } from '../../types';

export const oneShot = {
  "oneShot.movement.label": "翻译内置移动步骤",
  "oneShot.movement.question": "将 Atlas 的默认英文移动步骤翻译成当前语言吗？",
  "oneShot.movement.summary": "找到 {found} 项内置步骤。已翻译为{language}：{translated} 项。",
  "oneShot.vault.heading": "一次性翻译",
  "oneShot.vault.label": "翻译所有受支持的默认名称",
  "oneShot.vault.description": "翻译已保存的合集和战役中的英文状态名称和移动步骤。",
  "oneShot.vault.question": "将此仓库中的默认状态和移动步骤翻译成当前语言吗？",
  "oneShot.vault.summary": "找到 {found} 个默认名称。已翻译为{language}：{translated} 个。",
  "oneShot.failed": "有 {count} 处未能保存翻译。详情请查看控制台。",
  "oneShot.conditions.label": "翻译内置状态",
  "oneShot.conditions.question": "将 Atlas 的默认英文状态翻译成当前语言吗？",
  "oneShot.conditions.summary": "找到 {found} 项内置状态。已翻译为{language}：{translated} 项。",
  "oneShot.confirm": "翻译",
  "oneShot.unsupported": "Atlas 尚未提供当前语言的翻译。",
} satisfies Translation;
