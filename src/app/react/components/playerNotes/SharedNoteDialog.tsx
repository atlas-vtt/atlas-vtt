import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { portalHost } from '../../../host/portalHost';
import { t } from '../../../i18n';
import { CloseButton } from '../../../packages/components/primitives/CloseButton';
import { dialogOverlayMotion, useDialogWindowVariants } from '../../../packages/components/primitives/dialogMotion';
import { useDialogEscape } from '../../../packages/components/primitives/useDialogEscape';
import { useFocusTrap } from '../../../packages/components/primitives/useFocusTrap';
import { NoteLines, type NoteLinesProps } from './NoteLines';
import { SharedNoteByline, type SharedNote } from './SharedNoteCard';
import '../../../packages/components/primitives/input-modal.scss';

interface OpenNoteProps {
  readonly note: SharedNote;
  readonly follow: NonNullable<NoteLinesProps['follow']>;
  readonly onClose: () => void;
}

function OpenNote({ note, follow, onClose }: OpenNoteProps): React.JSX.Element {
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  const variants = useDialogWindowVariants();
  // One that fades away takes no key any more.
  const present = useIsPresent();
  useFocusTrap(sheet, present);
  useDialogEscape(sheet, present ? onClose : undefined);
  // Also where a link led on to another note: its text is read from the top.
  useEffect(() => sheet.current?.focus({ preventScroll: true }), [note.key]);
  return (
    <motion.div {...dialogOverlayMotion} className="atlas-vtt-plugin atlas-vtt-root atlas-shared-note-overlay" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <motion.div ref={sheet} variants={variants} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="atlas-modal atlas-shared-note-sheet">
        <header className="atlas-modal-header">
          <h3 id={titleId}>{note.name}</h3>
          <CloseButton onClick={onClose} />
        </header>
        <div key={note.key} className="atlas-shared-note-sheet__text">
          <SharedNoteByline note={note} dated />
          <div>{note.lines.length > 0 ? <NoteLines lines={note.lines} follow={follow} /> : <em>{t('playerNotes.blank')}</em>}</div>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** A shared note at full size, over the page it was opened from; `opening` tells one opening from the next, or one opened while the last fades would be that. */
export function SharedNoteDialog({ note, opening, doc, ...rest }: Omit<OpenNoteProps, 'note'> & { readonly note: SharedNote | undefined; readonly opening: number; readonly doc: Document }): React.ReactPortal {
  return createPortal(<AnimatePresence>{note && <OpenNote key={opening} note={note} {...rest} />}</AnimatePresence>, portalHost(doc));
}
