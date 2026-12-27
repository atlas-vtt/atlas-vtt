import React from 'react';
import { Eye, Folder, MapPin, ScrollText, UserCheck, Users } from 'lucide-react';
import type { NoteLine } from '../../../campaigns/playerNotes/noteText';
import type { SharedText } from '../../../campaigns/playerNotes/sharedTexts';
import { formatList, getLocale, t } from '../../../i18n';
import { Found, NoteLines } from './NoteLines';

/** A shared text and the lines its body shows. */
export interface SharedNote extends SharedText {
  readonly key: string;
  /** Its title, or what it is on or marks where it has none. */
  readonly name: string;
  readonly lines: readonly NoteLine[];
}

export const nameOf = ({ title, quest, pin }: SharedText): string => title || quest || (pin === undefined ? t('playerNotes.untitled') : t(`playerNotes.pin.${pin}`));

/** What a shared text is, who else reads it, and where the player filed it; `dated`, when it was last written. */
export function SharedNoteByline({ note: { title, readers, pin, quest, folder, at }, dated = false }: { readonly note: SharedNote; readonly dated?: boolean }): React.JSX.Element {
  const [Sign, who] = readers === 'all' ? [Users, t('playerNotes.everyone')] as const
    : readers.length === 0 ? [Eye, t('playerNotes.you')] as const
      : [UserCheck, formatList([t('playerNotes.youAmong'), ...readers])] as const;
  return (
    <span className="atlas-shared-note__byline">
      {pin !== undefined && <span><MapPin aria-hidden="true" />{t('playerNotes.pin', { kind: t(`playerNotes.pin.${pin}`) })}</span>}
      <span><Sign aria-hidden="true" />{who}</span>
      {quest !== undefined && title !== '' && <span><ScrollText aria-hidden="true" />{quest}</span>}
      {folder !== undefined && <span><Folder aria-hidden="true" />{folder}</span>}
      {dated && at !== undefined && <span>{new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(at)}</span>}
    </span>
  );
}

/** As many lines as the card has room for. */
const GLIMPSE = 6;

interface SharedNoteCardProps {
  readonly note: SharedNote;
  readonly query: string;
  readonly onOpen: (note: SharedNote, card: HTMLElement) => void;
}

/** A shared note or pin among the others, as its player sees it: its title, a glimpse of its text, and who reads it. The whole card opens it. */
export const SharedNoteCard = React.memo(function SharedNoteCard({ note, query, onOpen }: SharedNoteCardProps): React.JSX.Element {
  return (
    <button type="button" className="atlas-shared-note" aria-haspopup="dialog" onClick={(event) => onOpen(note, event.currentTarget)}>
      <span className="atlas-shared-note__title"><Found text={note.name} query={query} /></span>
      <span className="atlas-shared-note__glimpse"><NoteLines lines={note.lines.slice(0, GLIMPSE)} query={query} /></span>
      <SharedNoteByline note={note} />
    </button>
  );
});
