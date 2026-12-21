import React, { useId, useMemo, useRef, useState } from 'react';
import type { App, TFile } from 'obsidian';
import { CloseButton } from '../../../packages/components/primitives/CloseButton';
import { DropdownToggleRow } from '../../../packages/components/primitives/DropdownToggleRow';
import { SegmentedControl, type SegmentedOption } from '../../../packages/components/primitives/SegmentedControl';
import { t } from '../../../i18n';
import { NoteTokenRows, type PanelRun } from './NoteTokenRows';
import { TokenArtChoices, type ArtSource } from './TokenArtChoices';
import type { NoteArtSink, TokenArtSink } from './tokenArtSink';
import { useNoteTokens, type CardToken } from './useNoteTokens';

export interface TokenLinkPanelProps {
  app: App;
  /** Where its choices go: into the note and its links, or to the plugin whose sheet it is. */
  sink: TokenArtSink;
  /** Closes the panel; `refocus` gives focus back to the socket. */
  onClose: (refocus: boolean) => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
}

const SOURCES: readonly SegmentedOption<ArtSource>[] = [
  { value: 'tokens', label: t('statblockEditor.token.tokens') },
  { value: 'vault', label: t('vaultImages.list') },
];

/** The first choice of the open tab, which Down from the search reaches. */
const FIRST_CHOICE = '.atlas-sb-token-choice[tabindex="0"], .atlas-vault-images__card';

/** The Ring switch of the token the note's art is; kept when the art is no token's, so the row keeps its shape. */
function RingSwitch({ sink, busy, run }: { sink: NoteArtSink; busy: boolean; run: PanelRun }): React.JSX.Element {
  const { framed } = sink;
  return (
    <DropdownToggleRow
      label={t('statblockEditor.token.ring')}
      value={framed !== null && framed.showRing !== false}
      onChange={() => {
        if (framed) run('Setting the ring', () => sink.setRing(framed, framed.showRing === false));
      }}
      disabled={framed === null || busy}
      disabledReason={framed ? undefined : sink.src ? 'This art belongs to no token' : 'Add token art first'}
    />
  );
}

/**
 * What the token socket opens: one search, and a tab of the collection's tokens or of the vault's
 * images to take as the art; beside a note also the tokens linked to it and the Ring switch
 * (`NoteTokenRows`). What a choice does is the sink's.
 */
export function TokenLinkPanel({ app, sink, onClose, searchRef }: TokenLinkPanelProps): React.JSX.Element {
  const note = sink.kind === 'note' ? sink : null;
  const tokens = useNoteTokens(app, note?.notePath ?? null, sink.collectionId, true);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<ArtSource>('tokens');
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const linkedIds = useMemo(() => new Set(tokens.linked.map((token) => token.id)), [tokens.linked]);
  const vault = source === 'vault';

  const run: PanelRun = (label, action, after) => {
    if (busy) return;
    setBusy(label);
    void action()
      .catch((error: unknown) => console.error(`[Atlas] ${label} failed:`, error))
      .finally(() => {
        setBusy(null);
        after?.();
        // The control pressed may be gone ("Use its art" turns into the badge): focus stays in the panel.
        const panel = panelRef.current;
        panel?.win.requestAnimationFrame(() => {
          if (panel.isConnected && !panel.contains(panel.doc.activeElement)) panel.focus({ preventScroll: true });
        });
      });
  };

  const choose = (token: CardToken): void => run('Linking', () => sink.chooseToken(token), () => onClose(true));

  const chooseImage = (file: TFile): void => run('Setting the art', () => sink.chooseImage(file.path), () => onClose(true));

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    // Escape empties a search first; once empty, it closes the panel.
    if (event.key === 'Escape' && query !== '') {
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
      return;
    }
    if (event.key !== 'ArrowDown') return;
    const first = panelRef.current?.querySelector<HTMLElement>(FIRST_CHOICE);
    if (!first) return;
    event.preventDefault();
    first.focus();
  };

  return (
    <div ref={panelRef} className="atlas-sb-token-panel" role="dialog" aria-labelledby={titleId} aria-busy={busy !== null} tabIndex={-1}>
      <div className="atlas-sb-token-panel__header">
        <h3 id={titleId} className="atlas-sb-token-panel__title">{t('statblockEditor.token.art')}</h3>
        <CloseButton onClick={() => onClose(true)} />
      </div>
      <div className="atlas-sb-token-panel__body">
        {note && <NoteTokenRows sink={note} tokens={tokens} busy={busy !== null} run={run} />}
        <div className="atlas-sb-token-panel__controls">
          <input
            ref={searchRef}
            type="text"
            className="atlas-sb-token-panel__search"
            placeholder={vault ? t('vaultImages.searchPlaceholder') : t('statblockEditor.token.search')}
            aria-label={vault ? t('vaultImages.search') : t('statblockEditor.token.search')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onSearchKeyDown}
          />
          {note && <RingSwitch sink={note} busy={busy !== null} run={run} />}
        </div>
        <SegmentedControl className="atlas-sb-token-panel__sources" value={source} options={SOURCES} onChange={setSource} ariaLabel={t('statblockEditor.token.chooseFrom')} />
        <TokenArtChoices
          app={app}
          source={source}
          tokens={tokens}
          linkedIds={linkedIds}
          query={query}
          busy={busy !== null}
          chosenImage={sink.chosenImage}
          searchRef={searchRef}
          onChooseToken={choose}
          onChooseImage={chooseImage}
        />
      </div>
      <span className="atlas-sb-token-panel__hidden" role="status">{busy ? `${busy}…` : ''}</span>
    </div>
  );
}
