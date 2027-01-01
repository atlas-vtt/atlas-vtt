import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { t } from '../../i18n';
import type { SavedRecord } from '../../scanJob/book/bookDraft';
import { undoPreview } from '../../scanJob/book/importUndo';
import { Dialog } from '../common/Dialog';
import { Button } from '../common/primitives';
import { usePanel } from '../panel/PanelContext';
import { useHoldKeys } from '../read/useHoldKeys';
import { useBookWork, useExtractionState } from './useExtraction';

const NONE: SavedRecord = { saved: [], library: [] };

/**
 * Asks before the notes and pictures the last Import made go to the trash, the files it wrote over are put back and the
 * tokens it made leave Atlas's library; the tokens it only changed stay as they are.
 */
export function UndoDialog({ open, onClose, tokensOnly = false }: { open: boolean; onClose: () => void; tokensOnly?: boolean }): React.JSX.Element {
  const work = useBookWork();
  useHoldKeys(usePanel().keys, open);
  const record = useExtractionState((state): SavedRecord => state.draft ?? NONE);
  const lastImport = useExtractionState((state) => state.lastImport);
  const { notes, pictures, restored, tokens, changedTokens } = lastImport ? undoPreview(lastImport, record) : { notes: 0, pictures: 0, restored: 0, tokens: 0, changedTokens: 0 };
  const [busy, setBusy] = useState(false);
  // Why the last undo could not be done; the dialog stays for another try, and asks anew each time it opens.
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (open) setFailed(null);
  }, [open]);
  const undo = (): void => {
    setBusy(true);
    void work.book.undo().then((message) => {
      setBusy(false);
      setFailed(message);
      if (message === null) onClose();
    });
  };
  return (
    <Dialog
      open={open}
      title={t('undo.title')}
      icon={RotateCcw}
      className="asi-dialog--confirm asi-scan-undo"
      onClose={busy ? null : onClose}
      footer={<>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onClose}>{t('undo.cancel')}</Button>
        <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={undo}>{t('undo.confirm')}</Button>
      </>}
    >
      {notes > 0 && <p className="asi-dialog__message">{t('undo.notes', { count: notes })}</p>}
      {pictures > 0 && <p className="asi-dialog__message">{t('book.undo.pictures', { count: pictures })}</p>}
      {restored > 0 && <p className="asi-dialog__message">{t('book.undo.restored', { count: restored })}</p>}
      {tokens > 0 && <p className="asi-dialog__message">{t('book.undo.tokens', { count: tokens })}</p>}
      {changedTokens > 0 && <p className="asi-dialog__message">{t('book.undo.changedTokens', { count: changedTokens })}</p>}
      <p className="asi-dialog__message asi-muted">{t(tokensOnly ? 'tokens.undo.hint' : 'scan.undo.hint')}</p>
      {failed !== null && <p className="asi-help" role="alert">{t('undo.failed', { message: failed })}</p>}
    </Dialog>
  );
}
