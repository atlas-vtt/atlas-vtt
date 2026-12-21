import type { Message } from '../../types';

/** What Atlas Books says of Atlas Statblock Importer, the plugin it replaces, whose books it takes over. */
export const former = {
  'former.on': 'Atlas Books replaces Atlas Statblock Importer, which is still turned on. Turn Atlas Statblock Importer off under Community plugins, then turn Atlas Books off and on again.',
  'former.moved': 'Atlas Books took over your books and settings from Atlas Statblock Importer. You can uninstall Atlas Statblock Importer now.',
  'former.failed': 'Atlas Books could not copy your books over from Atlas Statblock Importer and stays off. It tries again the next time it starts.',
} satisfies Record<string, Message>;
