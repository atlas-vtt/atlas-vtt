import React from 'react';
import type { App } from 'obsidian';
import { useAtlasSettings } from '../keyboard/useMapHotkeys';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { DEFAULT_TOKEN_RING_STYLE, TOKEN_RING_PICTURES, type TokenRingStyle } from '../pixi/token-renderer/tokenRingStyle';
import { SettingChoiceRow } from '../react/components/command-palette/SettingRows';
import { SettingsService } from '../services/SettingsService';
import { t } from '../i18n';
import './token-ring-choice.scss';

const RINGS: readonly { style: TokenRingStyle; label: string }[] = [
  { style: 'iron', label: t('appearance.tokenRingIron') },
  { style: 'wood', label: t('appearance.tokenRingWood') },
];

/** What the tokens' rings are made of, each as the ring it gives and named by its tooltip, to click. */
export function TokenRingRow({ app }: { app: App }): React.JSX.Element {
  const settings = useAtlasSettings(SettingsService.forApp(app));
  const chosen = settings?.get('tokenRing') ?? DEFAULT_TOKEN_RING_STYLE;
  return (
    <SettingChoiceRow label={t('appearance.tokenRing')}>
      <div className="atlas-token-ring-choice" role="radiogroup" aria-label={t('appearance.tokenRing')}>
        {RINGS.map(({ style, label }) => (
          <LabelTooltip key={style} label={label}>
            <button
              type="button"
              role="radio"
              aria-checked={style === chosen}
              aria-label={label}
              className="atlas-token-ring-choice__option"
              onClick={() => settings?.set('tokenRing', style)}
            >
              <img src={TOKEN_RING_PICTURES[style]} alt="" draggable={false} />
            </button>
          </LabelTooltip>
        ))}
      </div>
    </SettingChoiceRow>
  );
}
