import type { Translation } from '../../types';

export const fix: Translation = {
  'fix.pointHint': '在 {field} 的文字上拖动框选。按 Esc 取消。',
  'fix.changed': { other: '{field}：已更改 {count} 张数据卡。' },
  'fix.here': '{field}：已修正此数据卡中的该字段。',
  'fix.nothing': '{field}：未作更改。',
  'fix.kept': { other: '你核对过的 {count} 处保留了原有数值。' },
  'fix.changeToo': { other: '一并更改' },
  'fix.differ': { other: '有 {count} 处与你在 {name} 上的修正不同。' },
  'fix.show': '查看',
  'fix.undo': '撤销',
  'book.ready': '所有字段均已核对，可以导入。',
};
