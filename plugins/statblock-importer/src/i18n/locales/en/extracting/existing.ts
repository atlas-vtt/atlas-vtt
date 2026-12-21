import type { Message } from '../../../types';

export const existing = {
  'existing.title': 'Already imported',
  'existing.statblocks': {
    one: '{count} of the statblocks you are importing already exists in {where}:',
    other: '{count} of the statblocks you are importing already exist in {where}:',
  },
  'existing.rootFolder': 'the vault',
  'existing.hint': 'Replace updates them in place: lines and properties you added stay, and tokens keep their place on maps and in encounters.',
  'existing.replace': 'Replace',
  'existing.keepBoth': 'Keep both',
  'existing.skip': 'Skip',
} satisfies Record<string, Message>;
