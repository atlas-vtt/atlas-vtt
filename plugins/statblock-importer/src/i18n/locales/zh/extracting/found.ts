import type { Translation } from '../../../types';

export const found: Translation = {
  'found.reading': '正在读取第 {done} / {total} 页',
  'found.stop': '停止读取',
  'found.pagesSkipped': { other: '有 {count} 页无法读取，已跳过：{pages}。' },
  'found.zero': { other: '在 {count} 页中未找到数据卡。' },
  'found.failed': '读取已停止：{message}',
  'found.tryAgain': '重试',
  'found.chooseAnother': '选择其他 PDF',
};
