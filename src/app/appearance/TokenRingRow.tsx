import React, { useState } from 'react';
import type { App } from 'obsidian';
import { SettingChoiceRow } from '../react/components/command-palette/SettingRows';
import { RingLibrary } from '../services/rings/RingLibrary';
import { RingButton } from '../ringPanel/RingButton';
import { RingPanel } from '../ringPanel/RingPanel';
import { RingPopover } from '../ringPanel/RingPopover';
import { useDefaultRing, useRingLibrary } from '../ringPanel/useRingLibrary';
import { lookSource } from '../tokenLooks/lookSource';
import { IRON_RING_ID } from '../tokenLooks/builtInRings';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import { t } from '../i18n';

/** The default ring, which every token without a ring of its own wears: a button that opens the ring panel's rings. */
export function TokenRingRow({ app }: { app: App }): React.JSX.Element {
  const defaultRing = useDefaultRing(app);
  // Followed as rings are read, renamed or deleted: the button names the ring tokens without a choice show, iron where the one set is gone.
  useRingLibrary(app);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const library = RingLibrary.forApp(app);
  const ring = defaultRing.id === null ? null : library.get(defaultRing.id) ?? library.get(IRON_RING_ID);
  const shown = lookSource.defaultRing();
  return (
    <SettingChoiceRow label={t('ringPanel.defaultRing')}>
      <div className="atlas-default-ring">
        <RingButton ring={ring} label={t('ringPanel.defaultRing')} open={anchor !== null} onClick={(button) => setAnchor((open) => (open ? null : button))} />
      </div>
      {anchor && (
        <RingPopover anchor={anchor} onClose={() => setAnchor(null)} label={t('ringPanel.defaultRing')}>
          <RingPanel
            app={app}
            part="rings"
            values={[{ ring: defaultRing.id, colour: null, background: undefined, over: false }]}
            look={{ shown: { ring: shown, colour: null, background: null, art: { picture: null, scale: 1, x: 0, y: 0 }, over: null, effects: [] }, pictureUrl: portraitPictureUrl }}
            art={null}
            onChange={(change) => { if ('ring' in change) defaultRing.set(change.ring); }}
          />
        </RingPopover>
      )}
    </SettingChoiceRow>
  );
}
