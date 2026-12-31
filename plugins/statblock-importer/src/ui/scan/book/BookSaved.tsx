import React, { useId } from 'react';
import { Keymap } from 'obsidian';
import { t } from '../../../i18n';
import type { SavedNote, SaveSummary } from '../../../extract/extractionState';
import { Button } from '../../common/primitives';
import { useAtlas, usePanel } from '../../panel/PanelContext';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useShowTokens } from '../../tokens/useShowTokens';

/** The done screen's title: the statblocks this import wrote or added to, else the notes it only added to, else the tokens it made, else those it only changed, else that it wrote nothing, and where there was nothing to write either, that nothing changed. */
export function savedTitle(summary: SaveSummary): string {
  const merged = summary.notes.filter(({ how }) => how === 'merged').length;
  if (summary.statblocks > 0) return t('book.saved.title', { count: summary.statblocks + merged });
  if (merged > 0) return t('book.saved.mergedTitle', { count: merged });
  const updated = summary.library?.updated ?? 0;
  const made = (summary.library?.tokens ?? 0) - updated + summary.tokens;
  if (made > 0) return t('book.saved.tokensTitle', { count: made });
  if (updated > 0) return t('book.saved.updatedTitle', { count: updated });
  return t(summary.notes.length + summary.leftOut.length + (summary.keptFiles ?? 0) > 0 ? 'book.saved.noneTitle' : 'book.saved.nothing');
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
    ...(summary.patched > 0 ? [{ text: t('book.saved.patched') }] : []),
    ...(summary.conflicts > 0 ? [{ text: t('book.saved.conflicts', { count: summary.conflicts }) }] : []),
    ...(summary.keptPictures > 0 ? [{ text: t('book.saved.keptPictures', { count: summary.keptPictures }) }] : []),
    ...(summary.keptFiles ? [{ text: t('book.saved.keptFiles', { count: summary.keptFiles }) }] : []),
  ];
}

/** How a statblock that got no token gets one; `null` where each has one. */
const tokenLine = (notes: SaveSummary['notes'], hasLibrary: boolean): string | null => (notes.some(({ token }) => !token) ? t(hasLibrary ? 'book.saved.noToken' : 'book.saved.noAtlas') : null);

/** What became of a note that held more than an import wrote, beside its name. */
const noteText = ({ how }: SavedNote): string => t(how === 'merged' ? 'book.saved.noteMerged' : 'book.saved.noteKept');

/** The ticked statblocks nothing was written of, by name or for one without by its page, each with the reason. */
function LeftOutList({ leftOut }: { leftOut: SaveSummary['leftOut'] }): React.JSX.Element {
  return (
    <ul className="asi-saved-notes" aria-label={t('book.saved.leftOut')}>
      {leftOut.map(({ name, page, why }, at) => (
        <li key={at} className="asi-saved-notes__row">
          <span>{[...(name === null ? [] : [name]), t('book.pageLabel', { page: page + 1 })].join(' · ')}</span>
          <span className="asi-muted">{t(why === 'empty' ? 'book.saved.empty' : 'book.saved.skipped')}</span>
        </li>
      ))}
    </ul>
  );
}

/** The notes this import found changed in the vault, each a way to it, opened in a tab of its own as any link of a note is, and what became of it. */
function SavedNotes({ notes }: { notes: SaveSummary['notes'] }): React.JSX.Element {
  const { app } = usePanel();
  return (
    <ul className="asi-saved-notes">
      {notes.map((note) => (
        <li key={note.path} className="asi-saved-notes__row">
          <a
            className="asi-saved-notes__link"
            href={note.path}
            onClick={(event) => {
              event.preventDefault();
              void app.workspace.openLinkText(note.path, '', Keymap.isModEvent(event.nativeEvent) || 'tab');
            }}
          >
            {note.name}
          </a>
          <span className="asi-muted">{noteText(note)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What an import just did, over the import list, whose rows show what it took: its title, the notes it did not write
 * whole and the statblocks it left out, each with the reason, where the rest went, and the ways to take it back, to its
 * tokens in Atlas and on.
 */
export function BookSaved({ onUndo }: { onUndo: () => void }): React.JSX.Element | null {
  const work = useBookWork();
  const summary = useExtractionState((state) => state.summary);
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const showTokens = useShowTokens();
  const hasLibrary = (useAtlas()?.tokens ?? null) !== null;
  const titleId = useId();
  if (!summary) return null;
  const missing = tokenLine(summary.notes, hasLibrary);
  const notes = summary.notes.filter(({ how }) => how !== undefined);
  return (
    <section className="asi-import-result" aria-labelledby={titleId}>
      <div className="asi-import-result__says" role="status">
        <h2 className="asi-import-result__title" id={titleId}>{savedTitle(summary)}</h2>
        {notes.length > 0 && <SavedNotes notes={notes} />}
        {summary.leftOut.length > 0 && <LeftOutList leftOut={summary.leftOut} />}
        {savedLines(summary, false).map((line) => <p key={line.text} className="asi-muted">{line.text}</p>)}
        {missing !== null && <p className="asi-muted">{missing}</p>}
      </div>
      <div className="asi-import-result__acts">
        {undoable && <Button type="button" variant="ghost" size="sm" onClick={onUndo}>{t('undo.confirm')}</Button>}
        {showTokens && <Button type="button" variant="secondary" size="sm" onClick={showTokens.open}>{t(showTokens.edits ? 'cut.editTokens' : 'book.saved.showTokens')}</Button>}
        <Button type="button" variant="default" size="sm" onClick={() => work.book.reopen()}>{t('tokens.saved.done')}</Button>
      </div>
    </section>
  );
}
