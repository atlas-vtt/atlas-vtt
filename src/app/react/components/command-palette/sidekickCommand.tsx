import React from 'react';
import { Smartphone } from 'lucide-react';
import { t } from '../../../i18n';
import type { CommandOption } from './types';

/** The palette's way to Sidekick: it opens the DM screen with Sidekick's panel and closes the palette. */
export function sidekickCommand(open: () => void, close: () => void): CommandOption {
  return {
    id: 'open-sidekick',
    icon: <Smartphone />,
    label: t('gmScreen.open', { name: t('gmScreen.name') }),
    keywords: ['sidekick', 'phone', 'tablet', 'remote', 'qr', 'companion', 'second screen', 'dm screen'],
    section: 'tools',
    action: () => {
      open();
      close();
    },
  };
}
