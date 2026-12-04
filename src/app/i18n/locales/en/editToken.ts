import type { Message } from '../../types';

export const editToken = {
  'editToken.none': 'None',
  'editToken.statblockDefault': 'Statblock default: {value}',
  'editToken.title': 'Edit token',
  'editToken.name': 'Name',
  'editToken.namePlaceholder': 'Token name',
  'editToken.showNameplate': 'Show nameplate',
  'editToken.speed': 'Speed',
  'editToken.speedDefault': 'Default: {value}',
  'editToken.nameplateSize': 'Nameplate size',
  'editToken.nameplateSizeDefault': 'Scene default: {value}',
  'editToken.nameplateSizeReset': 'Use the scene default',
  'editToken.nameplateSizeHint': 'The GM screen shows this size. Other screens scale it with their own default size.',
  'editToken.resources': 'Resources',
  'editToken.token': 'Token',
  'editToken.resetStatblock': 'Reset to statblock default',
} as const satisfies Record<string, Message>;
