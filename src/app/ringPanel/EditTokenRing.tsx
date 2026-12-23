import React, { useMemo, useState } from 'react';
import type { App } from 'obsidian';
import { Undo2 } from 'lucide-react';
import { Button } from '../packages/components/primitives/button';
import { LabelTooltip } from '../packages/components/primitives/tooltip';
import { AssetService } from '../services/AssetService';
import { RingLibrary } from '../services/rings/RingLibrary';
import type { TokenEntity } from '../types';
import { t } from '../i18n';
import type { FigureArt } from './LookFigure';
import { tokenArtUrl } from './MapRingPanel';
import { placedChange, placedPanelValue, withUpdates, type PlacedLook } from './placedLook';
import { RingButton } from './RingButton';
import { RingPanel } from './RingPanel';
import { RingPopover } from './RingPopover';
import { useImageSize } from './PreviewRing';
import { useShownLook } from './useShownLook';

interface EditTokenRingProps {
  app: App;
  token: TokenEntity;
  /** The placed token's own look as the dialog holds it until it is saved. */
  value: PlacedLook;
  onChange: (next: PlacedLook) => void;
}

/** What a placed token goes back to: nothing of its own, its library token's look; Ring Color stays, as the menu sets it. */
export const libraryLook = (value: PlacedLook): PlacedLook => ({ ...value, look: undefined, showRing: undefined });

/**
 * The ring row of a placed token's Edit token dialog: its ring as a button that opens the ring panel,
 * and a way back to its library token's look where it has changes of its own.
 */
export function EditTokenRing({ app, token, value, onChange }: EditTokenRingProps): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const library = useMemo(() => {
    const tokens = AssetService.getInstance(app).loadedTokenAssets();
    return (token.assetId !== undefined ? tokens.find(({ id }) => id === token.assetId) : undefined) ?? tokens.find(({ imagePath }) => imagePath === token.imagePath) ?? null;
  }, [app, token.assetId, token.imagePath]);
  const draft = useMemo(() => ({ ...token, ...value }), [token, value]);
  const shown = useShownLook(app, draft, library);
  const whole = shown.art.picture?.kind === 'vault' ? shown.art.picture.path : null;
  const url = tokenArtUrl(app, token, whole);
  const size = useImageSize(url ?? '');
  const art: FigureArt | null = url && size ? { url, ...size } : null;
  const ring = shown.ring ? RingLibrary.forApp(app).get(shown.ring.id) : null;
  const own = value.look !== undefined;
  return (
    <div className="atlas-edit-token__field">
      <span className="atlas-edit-token__label">{t('ringPanel.title')}</span>
      <div className="atlas-edit-token__ring">
        <RingButton ring={ring} colour={shown.colour} label={t('ringPanel.title')} open={anchor !== null} onClick={(button) => setAnchor((open) => (open ? null : button))} />
        <LabelTooltip label={t('ringPanel.libraryLook')}>
          <Button variant="ghost" size="icon" className="atlas-edit-token__ring-reset" aria-label={t('ringPanel.libraryLook')} disabled={!own} onClick={() => onChange(libraryLook(value))}>
            <Undo2 />
          </Button>
        </LabelTooltip>
      </div>
      {anchor && (
        <RingPopover anchor={anchor} onClose={() => setAnchor(null)} label={t('ringPanel.title')}>
          <RingPanel app={app} values={[placedPanelValue(shown)]} look={shown} art={art} wholeArt={whole !== null} onChange={(change) => onChange(withUpdates(value, placedChange(value, change)))} />
        </RingPopover>
      )}
    </div>
  );
}
