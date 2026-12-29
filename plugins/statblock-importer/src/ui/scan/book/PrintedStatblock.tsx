import React, { useLayoutEffect, useRef, useState } from 'react';
import { FileText, Maximize2 } from 'lucide-react';
import { rectWidth } from '../../../geometry/rect';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { boxesOf } from '../../../scanJob/book/ground';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { Dialog } from '../../common/Dialog';
import { LabelTooltip } from '../../common/primitives';
import { PrintPiece } from './PrintPiece';

/** Enlarged, a point of the page is this many CSS pixels, as far as the dialog has room. */
const ENLARGED = 2.4;
const DIALOG_WIDTH = 860;

function Parts({ statblock, widthOf }: { statblock: DraftStatblock; widthOf: (points: number) => number }): React.JSX.Element {
  return <>{boxesOf(statblock).parts.map((part, at) => <PrintPiece key={`${part.page}-${at}`} page={part.page} rect={part.rect} width={widthOf(rectWidth(part.rect))} label={t('book.pageLabel', { page: part.page + 1 })} />)}</>;
}

/** The statblock as the book prints it, every part of it in reading order, under the sheet it was read into; a click enlarges it. */
export function PrintedStatblock({ statblock }: { statblock: DraftStatblock }): React.JSX.Element {
  const host = useRef<HTMLButtonElement>(null);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return undefined;
    const measure = (): void => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const enlarge = t('print.enlarge');
  const widest = Math.max(1, ...boxesOf(statblock).parts.map((part) => rectWidth(part.rect)));
  return (
    <section className="asi-print" aria-label={t('print.title')}>
      <h4 className="asi-print__title">{t('print.title')}</h4>
      <LabelTooltip label={enlarge}>
        <button ref={host} type="button" className="asi-print__pages" aria-label={enlarge} onClick={() => setOpen(true)}>
          <Parts statblock={statblock} widthOf={(points) => (width * points) / widest} />
          <span className="asi-print__enlarge" aria-hidden="true"><Maximize2 /></span>
        </button>
      </LabelTooltip>
      <Dialog open={open} className="asi-print-dialog" title={statblockName(statblock) ?? t('scan.unnamed')} icon={FileText} closeOnBackdrop onClose={() => setOpen(false)}>
        <div className="asi-print-dialog__pages">
          <Parts statblock={statblock} widthOf={(points) => Math.min(DIALOG_WIDTH, points * ENLARGED)} />
        </div>
      </Dialog>
    </section>
  );
}
