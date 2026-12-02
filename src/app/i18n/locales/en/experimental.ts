import type { Message } from '../../types';

export const experimental = {
  'experimental.onlinePlay': 'Online play',
  'experimental.onlinePlayHint': 'Host a table that players join from their browsers: the online control at the bottom left of a map, and the account settings. While off, Atlas connects to nothing.',
} satisfies Record<string, Message>;
