import React, { useMemo, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { Undo2 } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import { panelPictureUrl } from './heldPictures';
import { shownArtPath, tokenArtUrl } from './MapRingPanel';
import { vaultArtSource } from './vellum/artSources';
import { changeWithVellum, type DialogVellums } from './vellum/dialogVellum';
import { placedBackground, placedLibraryToken, placedPanelValue, type PlacedLook } from './placedLook';
import { RingButton } from './RingButton';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';
import { useShownLook } from './useShownLook';

interface EditTokenRingProps {
  app: App;
  token: TokenEntity;
  /** The placed token's own look as the dialog holds it until it is saved. */
  value: PlacedLook;
  onChange: (next: PlacedLook) => void;
  /** The vellums the dialog is making, which its save waits for. */
  vellums: DialogVellums;
}

/** What a placed token goes back to: nothing of its own, its library token's look; Ring Color stays, as the menu sets it. */
export const libraryLook = (value: PlacedLook): PlacedLook => ({ ...value, look: undefined, showRing: undefined });

/**
 * The ring row of a placed token's Edit token dialog: its ring as a button that opens the ring panel,
 * and a way back to its library token's look where it has changes of its own.
 */
export function EditTokenRing({ app, token, value, onChange, vellums }: EditTokenRingProps): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const latest = useRef(value);
  latest.current = value;
  // A vellum taken before the dialog draws again lays itself over the value it sets now, not the one drawn last.
  const change = (next: PlacedLook): void => {
    latest.current = next;
    onChange(next);
  };
  const library = useMemo(() => placedLibraryToken(app, token), [app, token.assetId, token.imagePath]);
  const draft = useMemo(() => ({ ...token, ...value }), [token, value]);
  const shown = useShownLook(app, draft, library);
  const whole = shown.art.picture?.kind === 'vault' ? shown.art.picture.path : null;
  const art = tokenArtUrl(app, token, whole);
  const look = useMemo(() => ({ shown, pictureUrl: panelPictureUrl }), [shown]);
  const ring = shown.ring ? RingLibrary.forApp(app).get(shown.ring.id) : null;
  const own = value.look !== undefined;
  return (
    <div className="atlas-edit-token__field">
      <span className="atlas-edit-token__label">{t('ringPanel.title')}</span>
      <div className="atlas-edit-token__ring">
        <RingButton ring={ring} colour={shown.colour} label={t('ringPanel.title')} open={anchor !== null} onClick={(button) => setAnchor((open) => (open ? null : button))} />
        <LabelTooltip label={t('ringPanel.libraryLook')}>
          <Button variant="ghost" size="icon" className="atlas-edit-token__ring-reset" aria-label={t('ringPanel.libraryLook')} disabled={!own} onClick={() => change(libraryLook(value))}>
            <Undo2 />
          </Button>
        </LabelTooltip>
      </div>
      {anchor && (
        <RingPopover anchor={anchor} onClose={() => setAnchor(null)} label={t('ringPanel.title')}>
          <RingPanel
            app={app}
            values={[placedPanelValue(shown, placedBackground(value, library?.look))]}
            look={look}
            art={art}
            wholeArt={whole !== null}
            holdPictures
            vellumArt={{ sources: [vaultArtSource(app, shownArtPath(shown, token))], cutsPaper: false }}
            onChange={(asked) => changeWithVellum(app, { token, value, library, before: shown }, asked, change, () => latest.current, vellums)}
          />
        </RingPopover>
      )}
    </div>
  );
}
