import type { App } from 'obsidian';
import { t } from '../i18n';
import { translateVaultDefaults } from '../services/translateVaultDefaults';
import { addSettingButton } from '../ui/atlasButton';
import { oneShotAvailability, runOneShotTranslation } from '../ui/oneShotTranslation';
import type { AtlasSettingSection } from './settingSections';

const pending = new WeakSet<App>();

export function oneShotSettingsSections(app: App): AtlasSettingSection[] {
  const availability = oneShotAvailability();
  if (availability === 'hidden') return [];
  return [{
    heading: t('oneShot.vault.heading'),
    rows: [{
      name: t('oneShot.vault.label'),
      desc: t(availability === 'available' ? 'oneShot.vault.description' : 'oneShot.unsupported'),
      render: (setting) => {
        const run = async (): Promise<void> => {
          if (pending.has(app)) return;
          pending.add(app);
          button.disabled = true;
          try {
            await runOneShotTranslation({
              question: 'oneShot.vault.question',
              summary: 'oneShot.vault.summary',
              translate: () => translateVaultDefaults(app),
            });
          } finally {
            pending.delete(app);
            button.disabled = availability !== 'available';
          }
        };
        const button = addSettingButton(setting, { text: t('oneShot.confirm'), icon: 'languages', onClick: () => void run() });
        button.disabled = availability !== 'available';
      },
    }],
  }];
}
