import React from 'react';
import { Sparkles, Unlink } from 'lucide-react';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { TokenLookPortrait } from '../../../packages/components/shared/TokenLookPortrait';
import { t } from '../../../i18n';
import type { NoteArtSink } from './tokenArtSink';
import type { NoteTokens } from './useNoteTokens';
import { libraryTokenSubject } from '../../../tokenLooks/portraitLook';

/** Runs one of the panel's actions at a time, `label` saying what it does meanwhile. */
export type PanelRun = (label: string, action: () => Promise<unknown>, after?: () => void) => void;

interface NoteTokenRowsProps {
  sink: NoteArtSink;
  tokens: NoteTokens;
  busy: boolean;
  run: PanelRun;
}

/**
 * What the token panel shows only beside a note: the tokens linked to it, each unlinkable and the
 * one whose art the note shows marked, and the way to make a token of art no token links.
 */
export function NoteTokenRows({ sink, tokens, busy, run }: NoteTokenRowsProps): React.JSX.Element {
  const { collectionId } = sink;
  const canMake = tokens.loaded && tokens.linked.length === 0 && sink.artImage !== null && collectionId !== null;
  return (
    <>
      {tokens.linked.length > 0 && (
        <ul className="atlas-sb-token-panel__linked" aria-label={t('statblockEditor.token.linkedList')}>
          {tokens.linked.map((token) => (
            <li key={token.id} className="atlas-sb-token-panel__row">
              <TokenLookPortrait
                className="atlas-sb-token-panel__portrait"
                src={token.thumbnailUrl || token.imageUrl}
                alt=""
                token={libraryTokenSubject(token)}
                fit="close"
                pending={token.thumbnailPending}
              />
              <span className="atlas-sb-token-panel__name">{token.name}</span>
              {sink.isTheArt(token)
                ? <span className="atlas-sb-token-panel__badge">{t('statblockEditor.token.statblockImage')}</span>
                : <Button type="button" variant="ghost" size="sm" aria-disabled={busy || undefined} onClick={() => run('Setting the art', () => sink.useArtOf(token))}>{t('statblockEditor.token.useArt')}</Button>}
              <LabelTooltip label={t('statblockEditor.token.unlinkNamed', { name: token.name })}>
                <Button type="button" variant="ghost" size="icon" className="atlas-sb-token-panel__unlink" aria-disabled={busy || undefined} onClick={() => run('Unlinking', () => sink.unlink(token))}>
                  <Unlink aria-hidden="true" />
                </Button>
              </LabelTooltip>
            </li>
          ))}
        </ul>
      )}
      {canMake && (
        <Button type="button" variant="ghost" size="sm" className="atlas-sb-token-panel__make" aria-disabled={busy || undefined} onClick={() => run('Creating a token', () => sink.makeToken(collectionId))}>
          <Sparkles aria-hidden="true" />
          {t('statblockEditor.token.createFromArt')}
        </Button>
      )}
    </>
  );
}
