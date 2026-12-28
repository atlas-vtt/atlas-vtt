import type { SettingsService } from '../services/SettingsService';
import type { AtlasSettingRow } from '../settings/settingSections';
import { t } from '../i18n';
import { addSettingButton } from '../ui/atlasButton';
import type { UpdatesService } from './UpdatesService';
import type { UpdatesStore } from './updatesStore';
import type { UpdateWatch } from './UpdateWatch';

function waitingIds(store: UpdatesStore): string[] {
  return store.getSnapshot().parts.filter((part) => part.status === 'waiting').map((part) => part.id);
}

function statusName(store: UpdatesStore): string {
  const count = waitingIds(store).length;
  return count > 0 ? t('settings.updates.waiting', { count }) : t('settings.updates.allCurrent');
}

function buttonText(waiting: boolean, checking: boolean): string {
  if (waiting) return t('settings.updates.viewUpdates');
  return checking ? t('settings.updates.checking') : t('settings.updates.checkNow');
}

/** Whether updates of Atlas or its add-ons wait, with View updates or Check now, and the switch for the hourly look. */
export function updateSettingsRows(settings: SettingsService, store: UpdatesStore, watch: UpdateWatch, service: UpdatesService): AtlasSettingRow[] {
  return [
    {
      name: statusName(store),
      aliases: ['update', 'new version', 'upgrade', 'add-on'],
      render: setting => {
        const button = addSettingButton(setting, {
          onClick: () => {
            const [first] = waitingIds(store);
            if (first) service.open(first);
            else void watch.check({ force: true });
          },
        });
        const show = (): void => {
          setting.setName(statusName(store));
          const waiting = waitingIds(store).length > 0;
          const checking = watch.isChecking();
          button.setText(buttonText(waiting, checking));
          button.disabled = !waiting && checking;
          // An update waiting is the row's call to action: Atlas' filled button.
          button.toggleClass('btn--default', waiting);
          button.toggleClass('btn--outline', !waiting);
        };
        show();
        return store.subscribe(show);
      },
    },
    {
      name: t('settings.updates.checkForUpdates'),
      desc: t('settings.updates.checkForUpdatesDesc'),
      render: setting => {
        let unsubscribe: (() => void) | undefined;
        setting.addToggle(toggle => {
          toggle.setValue(settings.get('checkForUpdates'))
            .onChange(enabled => {
              if (settings.get('checkForUpdates') !== enabled) settings.set('checkForUpdates', enabled);
            });
          unsubscribe = settings.onChange(() => { toggle.setValue(settings.get('checkForUpdates')); });
        });
        return unsubscribe;
      },
    },
  ];
}
