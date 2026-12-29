import type { SettingsService } from '../services/SettingsService';
import type { Updates } from '../updates/registerUpdates';
import { updateSettingsRows } from '../updates/updateSettingsRows';
import type { AtlasSettingSection } from './settingSections';
import { t } from '../i18n';
import { addSettingButton } from '../ui/atlasButton';

export function changelogSettingsSection(settings: SettingsService, updates: Updates, version: string): AtlasSettingSection {
  return {
    heading: t('settings.updates.heading'),
    rows: [
      ...updateSettingsRows(settings, updates.store, updates.watch, updates.service),
      {
        name: t('settings.updates.notes'),
        desc: t('settings.updates.notesDesc', { version }),
        aliases: ['changelog', 'release notes', 'what is new', 'history', 'version'],
        render: setting => {
          addSettingButton(setting, { text: t('settings.updates.view'), onClick: () => updates.service.open() });
        },
      },
      {
        name: t('settings.updates.showAfterUpdates'),
        desc: t('settings.updates.showAfterUpdatesDesc'),
        render: setting => {
          let unsubscribe: (() => void) | undefined;
          setting.addToggle(toggle => {
            toggle.setValue(settings.get('showChangelogOnUpdate'))
              .onChange(enabled => {
                if (settings.get('showChangelogOnUpdate') !== enabled) settings.set('showChangelogOnUpdate', enabled);
              });
            // The preference can also change while the updates window is open.
            unsubscribe = settings.onChange(() => { toggle.setValue(settings.get('showChangelogOnUpdate')); });
          });
          return unsubscribe;
        },
      },
      {
        name: t('settings.updates.featureOnly'),
        desc: t('settings.updates.featureOnlyDesc'),
        render: setting => {
          let unsubscribe: (() => void) | undefined;
          setting.addToggle(toggle => {
            toggle.setValue(settings.get('changelogMajorUpdatesOnly'))
              .setDisabled(!settings.get('showChangelogOnUpdate'))
              .onChange(enabled => {
                if (settings.get('changelogMajorUpdatesOnly') !== enabled) settings.set('changelogMajorUpdatesOnly', enabled);
              });
            unsubscribe = settings.onChange(() => {
              toggle.setValue(settings.get('changelogMajorUpdatesOnly'));
              toggle.setDisabled(!settings.get('showChangelogOnUpdate'));
            });
          });
          return unsubscribe;
        },
      },
    ],
  };
}
