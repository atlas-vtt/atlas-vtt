import type { Translation } from '../../types';

export const uvtt: Translation = {
  'uvtt.importing': '正在导入 {file}…',
  'uvtt.couldNot': '无法导入 {file}。{problem}',
  'uvtt.unreadableFile': 'Atlas 无法读取此文件。请尝试通过文件选择器选取该文件。',
  'uvtt.notMaps': { other: '{files} 不是 Atlas 可以导入的地图。请拖入 .dd2vtt、.uvtt 或 .df2vtt 文件，或 WebM、MP4 视频。' },
  'uvtt.notMaps.touch': { other: '{files} 不是 Atlas 可以导入的地图。请选择 .dd2vtt、.uvtt 或 .df2vtt 文件，或 WebM、MP4 视频。' },
  'uvtt.openFailed': '无法打开「{name}」。它在「场景」标签页中。',
  'uvtt.collectionGone': '这个合集已不存在。请选择另一个合集后重试。',
};
