import type { Message } from '../../types';

export const watch = {
  'watch.heading': 'Watched folders',
  'watch.add': 'Watch a folder',
  'watch.empty': 'No folder is watched. Every PDF put in a watched folder is added to Atlas.',
  'watch.remove': 'Stop watching',
  'watch.defaultCollection': 'Default collection',
  'watch.pickFolder': 'Choose a folder to watch',
  'watch.noFolders': 'This vault holds no folders.',
  'watch.pickCollection': 'Choose the collection its books go to',
} satisfies Record<string, Message>;
