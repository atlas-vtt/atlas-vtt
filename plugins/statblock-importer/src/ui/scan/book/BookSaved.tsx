import React, { useId } from 'react';
import { Keymap } from 'obsidian';
import { t } from '../../../i18n';
import type { SaveSummary } from '../../../extract/extractionState';
import { Button } from '../../common/primitives';
import { useAtlas, usePanel } from '../../panel/PanelContext';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useShowTokens } from '../../tokens/useShowTokens';

/** The done screen's title: the statblocks this import wrote, else the tokens it made, else those it only changed, else that it changed nothing. */
export function savedTitle(summary: SaveSummary): string {
  if (summary.statblocks > 0) return t('book.saved.title', { count: summary.statblocks });
  const updated = summary.library?.updated ?? 0;
  const made = (summary.library?.tokens ?? 0) - updated + summary.tokens;
  if (made > 0) return t('book.saved.tokensTitle', { count: made });
  return updated > 0 ? t('book.saved.updatedTitle', { count: updated }) : t('book.saved.nothing');
}

/** Tokens made in a collection, named where Atlas says it. */
function madeLine(count: number, collection: string | null): string {
  return collection ? t('book.saved.collection', { count, collection }) : t('book.saved.library', { count });
}

/** Where the import's tokens went in Atlas's library: those it made, by collection, and those it changed where they lie. */
function libraryLines({ tokens, collection, updated = 0, elsewhere = [] }: NonNullable<SaveSummary['library']>): string[] {
  const madeHere = tokens - updated - elsewhere.reduce((sum, each) => sum + each.tokens, 0);
  return [
    ...(madeHere > 0 ? [madeLine(madeHere, collection)] : []),
    ...elsewhere.map((each) => madeLine(each.tokens, each.collection)),
    ...(updated > 0 ? [t('book.saved.updated', { count: updated })] : []),
  ];
}

/** What this import wrote beside the notes: pictures of statblocks and tokens, or only tokens where it writes no other. */
function writtenPictures(summary: SaveSummary, tokensOnly: boolean): string | null {
  if (tokensOnly) return summary.tokens > 0 ? t('book.saved.tokens', { count: summary.tokens }) : null;
  return summary.pictures > 0 || summary.tokens > 0 ? [t('book.saved.pictures', { count: summary.pictures }), t('book.saved.tokens', { count: summary.tokens })].join(' · ') : null;
}

/** A line of what an import did; `muted` for a count said beside the others. */
export interface SavedLine {
  readonly text: string;
  readonly muted?: boolean;
}

/** What an import wrote and where, under its title, line by line. */
export function savedLines(summary: SaveSummary, tokensOnly: boolean): SavedLine[] {
  const pictures = writtenPictures(summary, tokensOnly);
  const changed = summary.statblocks + summary.pictures + summary.tokens > 0 || summary.library !== null;
  return [
    ...(summary.statblocks + summary.pictures + summary.tokens > 0 ? [{ text: summary.folder ? t('book.saved.folder', { folder: summary.folder }) : t('book.saved.root') }] : []),
    ...(summary.library ? libraryLines(summary.library).map((text) => ({ text })) : []),
    ...(pictures ? [{ text: pictures, muted: true }] : []),
    ...(changed && summary.unchanged && summary.unchanged > 0 ? [{ text: t('book.saved.unchanged', { count: summary.unchanged }), muted: true }] : []),
    ...(summary.patched > 0 ? [{ text: t('book.saved.patched', { count: summary.patched }) }] : []),
    ...(summary.conflicts > 0 ? [{ text: t('book.saved.conflicts', { count: summary.conflicts }) }] : []),
    ...(summary.keptPictures > 0 ? [{ text: t('book.saved.keptPictures', { count: summary.keptPictures }) }] : []),
  ];
}

/** What becomes of the statblocks on a map: how a token is placed, and how a statblock without one gets it. */
function mapLines(notes: SaveSummary['notes'], hasLibrary: boolean): string[] {
  const without = notes.some(({ token }) => !token);
  return [
    ...(notes.some(({ token }) => token) ? [t('book.saved.toMap')] : []),
    ...(without ? [t(hasLibrary ? 'book.saved.noToken' : 'book.saved.noAtlas')] : []),
  ];
}

/** The notes this import wrote, each a way to it, opened in a tab of its own as any link of a note is, and whether it has a token. */
function SavedNotes({ notes }: { notes: SaveSummary['notes'] }): React.JSX.Element {
  const { app } = usePanel();
  return (
    <ul className="asi-saved-notes">
      {notes.map(({ name, path, token }) => (
        <li key={path} className="asi-saved-notes__row">
          <a
            className="asi-saved-notes__link"
            href={path}
            onClick={(event) => {
              event.preventDefault();
              void app.workspace.openLinkText(path, '', Keymap.isModEvent(event.nativeEvent) || 'tab');
            }}
          >
            {name}
          </a>
          <span className="asi-muted">{t(token ? 'book.saved.noteAndToken' : 'book.saved.noteOnly')}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * After the save: what this import wrote, by name, and where, the tokens that went into Atlas's collection, notes
 * the user changed in the vault and what was done to them, the way back to the book to pick more,
 * and the way to take the last import back where there is one. A book that makes tokens alone (`tokensOnly`) wrote
 * tokens only.
 */
export function BookSaved({ onUndo, tokensOnly = false }: { onUndo: () => void; tokensOnly?: boolean }): React.JSX.Element {
  const work = useBookWork();
  const summary = useExtractionState((state) => state.summary);
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const showTokens = useShowTokens();
  const hasLibrary = (useAtlas()?.tokens ?? null) !== null;
  const titleId = useId();
  if (!summary) return <section className="asi-step" />;
  return (
    <section className="asi-step asi-scan-fit" aria-labelledby={titleId}>
      <section className="asi-scan-card">
        <div className="asi-scan-card__says">
          <h2 className="asi-step__title" id={titleId}>{savedTitle(summary)}</h2>
          {summary.notes.length > 0 && <SavedNotes notes={summary.notes} />}
          {savedLines(summary, tokensOnly).map((line) => <p key={line.text} className={line.muted ? 'asi-muted' : undefined}>{line.text}</p>)}
          {mapLines(summary.notes, hasLibrary).map((line) => <p key={line} className="asi-muted">{line}</p>)}
        </div>
        <div className="asi-scan-card__actions">
          {showTokens && <Button type="button" variant="secondary" onClick={showTokens}>{t('book.saved.showTokens')}</Button>}
          {undoable && <Button type="button" variant="secondary" onClick={onUndo}>{t('undo.confirm')}</Button>}
          <Button type="button" variant="default" onClick={() => work.book.reopen()}>{t('book.saved.back')}</Button>
        </div>
      </section>
    </section>
  );
}
