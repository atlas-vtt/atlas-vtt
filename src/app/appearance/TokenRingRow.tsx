import React from 'react';
import type { App } from 'obsidian';
import { useAtlasSettings } from '../keyboard/useMapHotkeys';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { BUILT_IN_RING_IDS, builtInRing, IRON_RING_ID } from '../tokenLooks/builtInRings';
import { SettingChoiceRow } from '../react/components/command-palette/SettingRows';
import { SettingsService } from '../services/SettingsService';
import { t } from '../i18n';
import './token-ring-choice.scss';

/** The default ring, one of the built-in rings, each as its picture and named by its tooltip, to click. */
export function TokenRingRow({ app }: { app: App }): React.JSX.Element {
  const settings = useAtlasSettings(SettingsService.forApp(app));
  const chosen = settings ? settings.get('tokenRing') : IRON_RING_ID;
  const rings = BUILT_IN_RING_IDS.map((id) => builtInRing(id)!);
  return (
    <SettingChoiceRow label={t('appearance.tokenRing')}>
      <div className="atlas-token-ring-choice" role="radiogroup" aria-label={t('appearance.tokenRing')}>
        {rings.map(({ id, name, picture }) => (
          <LabelTooltip key={id} label={name}>
            <button
              type="button"
              role="radio"
              aria-checked={id === chosen}
              aria-label={name}
              className="atlas-token-ring-choice__option"
              onClick={() => settings?.set('tokenRing', id)}
            >
              <img src={picture} alt="" draggable={false} />
            </button>
          </LabelTooltip>
        ))}
      </div>
    </SettingChoiceRow>
  );
}
