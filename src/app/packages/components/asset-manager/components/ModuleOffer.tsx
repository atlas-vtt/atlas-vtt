import React from 'react';
import type { App } from 'obsidian';
import { Button } from '../../primitives/button';
import { PaneMessage } from './PaneMessage';
import { t } from '../../../../i18n';
import { useAtlasSettings } from '../../../../keyboard/useMapHotkeys';
import { installedModulePluginId, moduleState, type OptionalModule } from '../../../../modules/optionalModules';
import { withListed } from '../../../../services/preferences/syncedPreferences';

/**
 * What a module's tab shows while its plugin does not serve Atlas: what the module does, and the one step that brings
 * it. Get opens the plugin's page in Obsidian's community directory, which makes the request; Atlas makes none.
 * Hiding the tab uninstalls nothing; the settings' Optional tabs show it again. Obsidian announces no install, so the
 * plugin's state is read at each render.
 */
export function ModuleOffer({ app, module }: { app: App; module: OptionalModule }): React.JSX.Element {
  const settings = useAtlasSettings();
  const state = moduleState(app, module);
  const installedId = installedModulePluginId(app, module);

  return (
    <div className="atlas-asset-manager-content">
      <div className="atlas-empty-state">
        <PaneMessage
          icon={module.icon}
          title={t(module.name)}
          hint={t(module.description)}
          action={(
            <div className="atlas-module-offer__actions">
              {state === 'missing' && (
                <Button onClick={() => window.open(`obsidian://show-plugin?id=${module.pluginId}`)}>{t('am.module.get')}</Button>
              )}
              {state === 'off' && installedId && <Button onClick={() => void app.plugins?.enablePluginAndSave?.(installedId)}>{t('am.module.turnOn')}</Button>}
              {settings && (
                <Button variant="ghost" onClick={() => settings.set('hiddenTabs', withListed(settings.get('hiddenTabs'), module.tab, true))}>
                  {t('audio.library.offerHide')}
                </Button>
              )}
            </div>
          )}
        />
      </div>
    </div>
  );
}
