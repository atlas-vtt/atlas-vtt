import React, { useEffect, useState } from 'react';
import { Dices } from 'lucide-react';
import { sameChoice, type SystemChoice } from '../../../extract/bookSystem';
import { t } from '../../../i18n';
import { Dialog } from '../../common/Dialog';
import { Button } from '../../common/primitives';
import { useBookSession } from '../../panel/PanelContext';
import { SystemField, useSystems, useTemplates } from '../SystemField';
import { useExtraction } from '../useExtraction';

/**
 * The game system the book is read for, changed after it was read: a book read by its text is read again, keeping its
 * boxes, answers and changed values; a book of scanned pages only takes the new template.
 */
export function SystemDialog({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const job = useBookSession();
  const extraction = useExtraction();
  const templates = useTemplates(job.atlas);
  const systems = useSystems(job.atlas);
  const [chosen, setChosen] = useState<SystemChoice | undefined>(undefined);
  const current = open ? job.system.chosen() : undefined;
  useEffect(() => {
    if (open) setChosen(job.system.chosen());
  }, [open, job]);
  const change = (): void => {
    onClose();
    if (chosen) extraction.chooseSystem(chosen);
  };
  return (
    <Dialog
      open={open}
      className="asi-book-system-dialog"
      title={t('book.system.title')}
      icon={Dices}
      onClose={onClose}
      footer={<>
        <Button type="button" variant="outline" size="sm" onClick={onClose}>{t('undo.cancel')}</Button>
        <Button type="button" variant="default" size="sm" disabled={chosen === undefined || sameChoice(chosen, current)} onClick={change}>{t('book.system.change')}</Button>
      </>}
    >
      <div className="asi-book-save">
        {templates && <SystemField templates={templates} systems={systems} value={chosen} onChange={setChosen} scannedFor={job.scannedFor()} />}
        {extraction.readsAgain && <span className="asi-help">{t('book.system.again')}</span>}
      </div>
    </Dialog>
  );
}
