import type { Message } from '../../types';

export const tokens = {
  'tokens.showBadges': 'Show instance badges',
  'tokens.showBadgesHint': 'Numbers tokens that share an image',
  'tokens.showNameplates': 'Show nameplates',
  'tokens.nameplateSize': 'Nameplate size',
  'tokens.nameplateSizeHint': 'The text size of names on the GM screen in this scene.',
  'tokens.showResourceBars': 'Show {name} bars',
  'tokens.showResourceWheels': 'Show {name} wheels',
} as const satisfies Record<string, Message>;
