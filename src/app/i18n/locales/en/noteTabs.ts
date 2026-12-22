import type { Message } from '../../types';

export const noteTabs = {
  'noteTabs.notes': 'Notes',
} as const satisfies Record<string, Message>;
