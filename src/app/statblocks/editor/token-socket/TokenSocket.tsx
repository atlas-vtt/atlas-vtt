import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import type { App } from 'obsidian';
import { Trash2 } from 'lucide-react';
import { useAnchoredPopoverVariants } from '../../../packages/components/primitives/dialogMotion';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { TokenLookPortrait } from '../../../packages/components/shared/TokenLookPortrait';
import { useKeepInView } from '../../../packages/components/primitives/useKeepInView';
import type { ImageBlock } from '../../model/templateTypes';
import { valueText } from '../../values/valueText';
import { usePaneEdit } from '../statblock-pane/paneEditContext';
import { useHostArt } from '../values-sheet/sheetArt';
import { InertTokenSocket } from './InertTokenSocket';
import { TokenLinkPanel } from './TokenLinkPanel';
import { TokenSocketFace } from './TokenSocketFace';
import { hostArtSink, noteArtSink, type TokenArtSink } from './tokenArtSink';
import { useSocketDismiss } from './useSocketDismiss';
import { useSocketPlacement } from './useSocketPlacement';
import { t } from '../../../i18n';
import './token-socket.scss';
import { portalHost } from '../../../host/portalHost';
import { REFRESH_ASSETS } from '../../../services/assetEvents';
import { libraryTokenSubject } from '../../../tokenLooks/portraitLook';

export interface TokenSocketProps {
  block: ImageBlock;
  /** The art as the card draws it; shown inside the socket while the note names an image the vault holds. */
  art: React.ReactNode;
}

interface PanelSocketProps {
  app: App;
  shape: ImageBlock['shape'];
  /** The art the socket holds; null for an empty socket. */
  shown: React.ReactNode | null;
  prompt: string;
  label: string;
  sink: TokenArtSink;
}

/** The socket's button and the token panel it opens, whichever sink takes the panel's choices. */
function PanelSocket({ app, shape, shown, prompt, label, sink }: PanelSocketProps): React.JSX.Element {
  const [socket, setSocket] = useState<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const variants = useAnchoredPopoverVariants();
  const placement = useSocketPlacement(socket, open);
  const keepInView = useKeepInView(popoverRef, open && placement !== null, placement?.above ? 'top' : 'bottom', placement?.key);

  const close = useCallback((refocus: boolean): void => {
    setOpen(false);
    if (refocus) socket?.focus({ preventScroll: true });
  }, [socket]);

  const placed = placement !== null;
  useEffect(() => {
    if (open && placed) searchRef.current?.focus({ preventScroll: true });
  }, [open, placed]);

  useSocketDismiss(app, open, socket, popoverRef, close);

  return (
    <>
      <LabelTooltip label={label}>
        <TokenSocketFace
          ref={setSocket}
          shape={shape}
          art={shown}
          prompt={prompt}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((was) => !was)}
        />
      </LabelTooltip>
      {socket && createPortal(
        <AnimatePresence>
          {open && placement && (
            <div
              key="token-panel"
              ref={popoverRef}
              className="atlas-vtt-plugin atlas-sb-token-popover"
              data-above={placement.above || undefined}
              style={{ ...placement.style, ...keepInView.style }}
            >
              <motion.div className="atlas-sb-token-popover__motion" variants={variants} initial="hidden" animate="visible" exit="exit">
                <TokenLinkPanel app={app} sink={sink} onClose={close} searchRef={searchRef} />
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        portalHost(socket.doc),
      )}
    </>
  );
}

/** The trash on a plugin's socket while it holds art: the art goes, as the panel has no way to take it away. */
function ArtTrash({ onRemove }: { onRemove: () => void }): React.JSX.Element {
  return (
    <LabelTooltip label={t('statblockEditor.token.removeArt')}>
      <button type="button" className="atlas-sb-token-socket__trash" onClick={onRemove}>
        <Trash2 aria-hidden="true" />
      </button>
    </LabelTooltip>
  );
}

/**
 * The Image block in the statblock beside its note: a button around the art
 * (or an empty socket) that opens the panel where tokens are linked to the
 * statblock and its art is chosen. In another plugin's sheet the same panel
 * hands the choice to the plugin. The runtime card has no socket.
 */
export function TokenSocket({ block, art }: TokenSocketProps): React.JSX.Element {
  const pane = usePaneEdit();
  const host = useHostArt();
  // A token's ring changes outside the note: the socket draws the art again when the asset index says so.
  const [, assetsChanged] = useReducer((count: number): number => count + 1, 0);
  useEffect(() => {
    const ref = pane.app.workspace.on(REFRESH_ASSETS, assetsChanged);
    return () => pane.app.workspace.offref(ref);
  }, [pane.app]);

  const field = pane.sheet.fields.get(block.field);
  if (!field || !pane.writable) return <>{art}</>;
  const { notePath } = pane;
  const sink = notePath !== undefined ? noteArtSink(pane, notePath, field) : host ? hostArtSink(pane.app, host) : null;
  if (!sink) return <InertTokenSocket block={block} art={art} />;
  const { src } = sink;

  if (sink.kind === 'note') {
    const named = valueText(pane.read(field).value) !== '';
    // A portrait is the card's own drawing, which shows a linked token's art too where the note's cannot be shown.
    const shown = block.shape === 'token' && src
      ? <TokenLookPortrait className="atlas-sb-token-image" src={src} alt="" token={libraryTokenSubject(sink.framed)} />
      : art;
    return (
      <PanelSocket
        app={pane.app}
        shape={block.shape}
        shown={src ? shown : null}
        prompt={named ? t('statblockEditor.token.artMissing') : t('statblockEditor.token.addArt')}
        label={t('statblockEditor.token.link')}
        sink={sink}
      />
    );
  }

  // The card draws the values' image, not the plugin's art: the socket draws that itself.
  const shown = block.shape === 'token'
    ? <TokenLookPortrait className="atlas-sb-token-image" src={src} alt="" token={libraryTokenSubject(null)} />
    : <img className="atlas-sb-portrait-image" src={src} alt="" draggable={false} decoding="async" />;
  return (
    <span className="atlas-sb-token-socket-host" data-shape={block.shape}>
      <PanelSocket app={pane.app} shape={block.shape} shown={src ? shown : null} prompt={t('statblockEditor.token.addArt')} label={t('statblockEditor.token.choose')} sink={sink} />
      {src && <ArtTrash onRemove={sink.remove} />}
    </span>
  );
}
