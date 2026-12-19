import type { Message } from '../../types';

export const found = {
  'found.countLive': { one: '{count} statblock found', other: '{count} statblocks found' },
  'found.refused.missing-file': 'The PDF is no longer where it was.',
} satisfies Record<string, Message>;
