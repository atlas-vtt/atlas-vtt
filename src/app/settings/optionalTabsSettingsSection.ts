import { t } from '../i18n';
import { OPTIONAL_MODULES } from '../modules/optionalModules';
import { getTabDisplayName } from '../packages/components/asset-manager/types';
import { withListed } from '../services/preferences/syncedPreferences';
import type { SettingsService } from '../services/SettingsService';
import type { AtlasSettingSection } from './settingSections';

/** One switch per optional module's asset manager tab, so a tab the GM hid can be shown again. */
export function optionalTabsSettingsSection(settings: SettingsService): AtlasSettingSection {
  return {
    heading: t('settings.optionalTabs.heading'),
    rows: OPTIONAL_MODULES.map((module) => ({
      name: getTabDisplayName(module.tab),
      render: (setting) => {
        setting.addToggle((toggle) => {
          toggle.setValue(!settings.get('hiddenTabs').includes(module.tab))
            .onChange((on) => settings.set('hiddenTabs', withListed(settings.get('hiddenTabs'), module.tab, !on)));
        });
      },
    })),
  };
}
