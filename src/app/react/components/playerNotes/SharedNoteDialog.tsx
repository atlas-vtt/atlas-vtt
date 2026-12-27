import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { portalHost } from '../../../host/portalHost';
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
  useFocusTrap(sheet);
  useDialogEscape(sheet, onClose);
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
          <div><NoteLines lines={note.lines} follow={follow} /></div>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** A shared note at full size, over the page it was opened from. */
export function SharedNoteDialog({ note, doc, ...rest }: Omit<OpenNoteProps, 'note'> & { readonly note: SharedNote | undefined; readonly doc: Document }): React.ReactPortal {
  return createPortal(<AnimatePresence>{note && <OpenNote note={note} {...rest} />}</AnimatePresence>, portalHost(doc));
}
