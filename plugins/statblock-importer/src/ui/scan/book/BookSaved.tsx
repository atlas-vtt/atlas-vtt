import React, { useId } from 'react';
import { Keymap } from 'obsidian';
import { t } from '../../../i18n';
import type { SavedNote, SaveSummary } from '../../../extract/extractionState';
import { Button } from '../../common/primitives';
import { useAtlas, usePanel } from '../../panel/PanelContext';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useShowTokens } from '../../tokens/useShowTokens';

/** The done screen's title: the statblocks this import wrote or added to, else the notes it only added to, else the tokens it made, else those it only changed, else that it wrote nothing, and where there was nothing to write either (`waiting`: ticked statblocks still not imported), that nothing changed. */
export function savedTitle(summary: SaveSummary, waiting = 0): string {
  const merged = summary.notes.filter(({ how }) => how === 'merged').length;
  if (summary.statblocks > 0) return t('book.saved.title', { count: summary.statblocks + merged });
  if (merged > 0) return t('book.saved.mergedTitle', { count: merged });
  const updated = summary.library?.updated ?? 0;
  const made = (summary.library?.tokens ?? 0) - updated + summary.tokens;
  if (made > 0) return t('book.saved.tokensTitle', { count: made });
  if (updated > 0) return t('book.saved.updatedTitle', { count: updated });
  return t(summary.notes.length + summary.leftOut.length + summary.withoutArt + waiting > 0 ? 'book.saved.noneTitle' : 'book.saved.nothing');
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
    ...(summary.withoutArt > 0 ? [{ text: t('book.saved.withoutArt', { count: summary.withoutArt }) }] : []),
    ...(summary.patched > 0 ? [{ text: t('book.saved.patched') }] : []),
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

/** What became of a note, beside its name. */
const noteText = ({ how, token }: SavedNote): string => t(how === 'merged' ? 'book.saved.noteMerged' : how === 'kept' ? 'book.saved.noteKept' : token ? 'book.saved.noteAndToken' : 'book.saved.noteOnly');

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

/** The notes this import wrote or was asked for, each a way to it, opened in a tab of its own as any link of a note is, and what became of it. */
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
 * After the save: what this import wrote, by name, what it left out and why, and where, the tokens that went into Atlas's collection, notes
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
  const { notYet = 0 } = summary;
  return (
    <section className="asi-step asi-scan-fit" aria-labelledby={titleId}>
      <section className="asi-scan-card">
        <div className="asi-scan-card__says">
          <h2 className="asi-step__title" id={titleId}>{savedTitle(summary, notYet)}</h2>
          {summary.notes.length > 0 && <SavedNotes notes={summary.notes} />}
          {summary.leftOut.length > 0 && <LeftOutList leftOut={summary.leftOut} />}
          {savedLines(summary, tokensOnly).map((line) => <p key={line.text} className={line.muted ? 'asi-muted' : undefined}>{line.text}</p>)}
          {notYet > 0 && <p>{t('book.saved.notYet', { count: notYet })}</p>}
          {mapLines(summary.notes, hasLibrary).map((line) => <p key={line} className="asi-muted">{line}</p>)}
        </div>
        <div className="asi-scan-card__actions">
          {showTokens && <Button type="button" variant="secondary" onClick={showTokens.open}>{t(showTokens.edits ? 'cut.editTokens' : 'book.saved.showTokens')}</Button>}
          {undoable && <Button type="button" variant="secondary" onClick={onUndo}>{t('undo.confirm')}</Button>}
          <Button type="button" variant="default" onClick={() => work.book.reopen()}>{t('book.saved.back')}</Button>
        </div>
      </section>
    </section>
  );
}
