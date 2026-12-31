import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { LucideIcon } from 'lucide-react';
import { usePanelKeys } from '../panel/PanelContext';
import { DialogLayer } from './dialogLayer';
import { usePanelModal } from './panelModal';
import { usePrefersReducedMotion } from './usePrefersReducedMotion';
import { CloseButton, EASE_OUT_CONTROL_POINTS, handledByAnotherControl, PANEL_ENTER_MS, PANEL_EXIT_MS } from './primitives';
import { SCROLL_AREA } from '../kit/scrollArea';

interface DialogProps {
  readonly open: boolean;
  readonly title: string;
  /** Before the title, as every dialog of Atlas's shows one. */
  readonly icon: LucideIcon;
  /** Escape and the close button call it; leave it out while the dialog must stay (an import being written). */
  readonly onClose: (() => void) | null;
  /** Accessible label for the close button; defaults to the kit's "Close". */
  readonly closeLabel?: string;
  /** Pressing the dimmed backdrop outside the dialog closes it. */
  readonly closeOnBackdrop?: boolean;
  /** Custom focus target when the dialog closes; defaults to the element focused before it opened. */
  readonly returnFocus?: () => void;
  readonly className?: string;
  readonly children: React.ReactNode;
  readonly footer?: React.ReactNode;
}

/**
 * A dialog inside the import tab: the elevated surface with Atlas's panel corner and close header,
 * over a dimmed tab, modal to the document only while its panel is (`usePanelModal`). It opens and closes as Atlas's
 * dialogs do (fade, rise and grow; reduced motion: a fade), takes focus while open and gives it back, and closes on an
 * Escape no control inside used, also one pressed in its panel or on the page before the focus is in it. Obsidian gives
 * Escape to the book's keys before the page hears it: there the dialog comes first too, before the tool under it.
 */
export function Dialog({ open, title, icon: Icon, onClose, closeLabel, closeOnBackdrop = false, returnFocus, className, children, footer }: DialogProps): React.JSX.Element {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<HTMLDivElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const modal = usePanelModal();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;

  const keys = usePanelKeys();
  useEffect(() => (open && keys ? keys.useEscape(() => {
    if (!closeRef.current) return false;
    closeRef.current();
    return true;
  }) : undefined), [open, keys]);

  useEffect(() => {
    if (!open) return undefined;
    const element = panel.current;
    const before = element?.ownerDocument.activeElement as HTMLElement | null;
    // The dialog itself takes focus (a control that asks for it keeps it): a focused close button would show its tooltip at once.
    const wanted = element?.querySelector<HTMLElement>('[autofocus]');
    (wanted ?? element)?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent): void => {
      // A select with its list open closes that first.
      if (event.key !== 'Escape' || handledByAnotherControl(event) || !closeRef.current || (event.target as Element | null)?.matches('[role="combobox"][aria-expanded="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    // An Escape pressed while the focus is not in the dialog (before it took the focus, after a press on the dimmed
    // page) is still the dialog's: heard before the panel's own listener, it closes the dialog and nothing behind it.
    const doc = element?.ownerDocument;
    const around = element?.closest('.asi-panel, .asi-book-window, .asi-screen-book');
    const onKeyAround = (event: KeyboardEvent): void => {
      const target = event.target as Node | null;
      // A select's list lies beside the dialog in its layer, and closes by itself.
      if (event.key !== 'Escape' || !closeRef.current || !element || element.parentElement?.contains(target)) return;
      if (target !== doc?.body && !around?.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
    };
    element?.addEventListener('keydown', onKey);
    doc?.addEventListener('keydown', onKeyAround, true);
    return () => {
      element?.removeEventListener('keydown', onKey);
      doc?.removeEventListener('keydown', onKeyAround, true);
      if (returnFocusRef.current) returnFocusRef.current();
      else before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  const ease = [...EASE_OUT_CONTROL_POINTS] as [number, number, number, number];
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={setLayer}
          className="asi-dialog-layer"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: PANEL_EXIT_MS / 1000, ease }}
          onClick={closeOnBackdrop && onClose ? onClose : undefined}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal={modal}
            tabIndex={-1}
            aria-labelledby={titleId}
            className={className ? `asi-dialog ${className}` : 'asi-dialog'}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98, transition: { duration: PANEL_EXIT_MS / 1000, ease } }}
            transition={{ duration: PANEL_ENTER_MS / 1000, ease }}
            onClick={closeOnBackdrop ? (event) => event.stopPropagation() : undefined}
          >
            <header className="asi-dialog__head">
              <h2 className="asi-dialog__title" id={titleId}>
                <span className="asi-dialog__icon" aria-hidden="true"><Icon /></span>
                <span>{title}</span>
              </h2>
              {onClose && <CloseButton onClick={onClose} {...(closeLabel ? { 'aria-label': closeLabel } : {})} />}
            </header>
            <div className={`asi-dialog__body ${SCROLL_AREA}`}><DialogLayer value={layer}>{children}</DialogLayer></div>
            {footer && <footer className="asi-dialog__foot">{footer}</footer>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
