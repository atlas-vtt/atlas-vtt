import React, { useState } from 'react';
import type { App } from 'obsidian';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { RingButton } from '../../../ringPanel/RingButton';
import { RingPanel } from '../../../ringPanel/RingPanel';
import { RingPopover } from '../../../ringPanel/RingPopover';
import { panelValueOf, withShownBackground } from '../../../ringPanel/ringPanelModel';
import { vaultArtSource } from '../../../ringPanel/vellum/artSources';
import { AssetService } from '../../../services/AssetService';
import { RingLibrary } from '../../../services/rings/RingLibrary';
import { libraryTokenSubject } from '../../../tokenLooks/portraitLook';
import { useTokenLook } from '../../../tokenLooks/useTokenLook';
import { t } from '../../../i18n';
import { runInBackground } from '../../../utils/backgroundTask';
import type { NoteArtSink } from './tokenArtSink';

/**
 * The ring of the token the note's art is, as a button with its picture and name that opens the ring panel, as on a
 * creator's card. Kept, disabled with its reason, where the art is no token's, so the row keeps its shape. Each choice
 * is stored at once on the library token, which its copies on maps follow.
 */
export function TokenRingChoice({ app, sink, busy }: { app: App; sink: NoteArtSink; busy: boolean }): React.JSX.Element {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { framed } = sink;
  // The library token as the index holds it now: the sink was read before the last choice was stored.
  const token = (framed && AssetService.getInstance(app).loadedTokenAssets().find(({ id }) => id === framed.id)) ?? framed;
  const look = useTokenLook(libraryTokenSubject(token));
  const ring = token && look.shown.ring ? RingLibrary.forApp(app).get(look.shown.ring.id) : null;
  const button = (
    <RingButton
      ring={ring ?? null}
      colour={token ? look.shown.colour : null}
      label={t('statblockEditor.token.ring')}
      disabled={token === null || busy}
      open={anchor !== null}
      onClick={(element) => setAnchor((open) => (open ? null : element))}
    />
  );
  return (
    <>
      {token ? button : <LabelTooltip label={sink.src ? t('statblockEditor.token.ringNoToken') : t('statblockEditor.token.ringNoArt')}><span>{button}</span></LabelTooltip>}
      {anchor && token && (
        <RingPopover anchor={anchor} onClose={() => setAnchor(null)} label={t('statblockEditor.token.ring')}>
          <RingPanel
            app={app}
            values={[withShownBackground(panelValueOf(token.look, token.showRing), look.shown.ring !== null)]}
            look={look}
            art={sink.src || null}
            wholeArt={token.look?.art !== undefined}
            vellumArt={{ tokens: [{ source: vaultArtSource(app, token.look?.art?.picture ?? token.imagePath), shown: () => look.shown }], cutsPaper: false }}
            // Not through the panel's `run`, which hands focus back to the token panel: it stays in the ring panel.
            onChange={(change) => { runInBackground(sink.setLook(token, change), 'Setting the ring'); }}
          />
        </RingPopover>
      )}
    </>
  );
}
