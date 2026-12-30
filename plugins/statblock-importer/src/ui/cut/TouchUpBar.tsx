import React, { useEffect, useId, useRef } from 'react';
import { RotateCcw, Undo2 } from 'lucide-react';
import { t } from '../../i18n';
import { Button, SegmentedControl, Slider, TooltipProvider } from '../common/primitives';
import { isTextField } from '../common/viewKeys';
import type { Crop } from '../../scanJob/book/bookDraft';
import { usePageCount } from '../panel/PanelContext';
import { focusPages } from '../read/pagesFocus';
import { shownPages } from '../read/pageView';
import { useBookView, useDraft } from '../scan/book/BookContext';
import { WhyButton } from '../scan/book/WhyButton';
import { adds, cropOf, doneTouching, type CutOwner, type CutStage } from './cutStage';
import { BRUSH_KEY_STEP, brushSize, brushStep } from './touchUpState';
import { useCutStage, useFigureOutcome } from './useCut';
import { useTouchUp } from './useTouchUp';

type Way = 'add' | 'erase';

const setBrush = (stage: CutStage, brush: Partial<{ keep: boolean; size: number }>): void => stage.setState((state) => ({ brush: { ...state.brush, ...brush } }));

/** Read by shape: a node of a popout window is no `Node` of this window. */
const isNode = (target: EventTarget | null): target is Node => target !== null && 'nodeType' in target;

/**
 * The brush's keys while a figure is touched up, heard before whatever else listens in the window, where the focus is in
 * the book or nowhere: the panel's own keys rest meanwhile (`ScanKeys.hold`), but for Escape, which is Done as Enter is.
 */
function useBrushKeys(bar: React.RefObject<HTMLElement | null>, done: () => void): void {
  const { stage, keys } = useBookView();
  const edit = useTouchUp();
  useEffect(() => keys.hold(), [keys]);
  useEffect(() => keys.useEscape(() => {
    done();
    return true;
  }), [keys, done]);
  useEffect(() => {
    const doc = bar.current?.ownerDocument;
    const book = bar.current?.closest('.asi-scan');
    const win = doc?.defaultView;
    if (!doc || !win || !book) return undefined;
    const used = (event: KeyboardEvent): boolean => {
      if (event.key === 'Alt') return true;
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey || event.key.toLowerCase() !== 'z') return false;
        edit({ type: event.shiftKey ? 'redo' : 'undo' });
        return true;
      }
      if (event.key === 'Enter') {
        // A button in the bar reached with the keyboard is pressed with it.
        if ((event.target as Partial<Element> | null)?.closest?.('button')) return false;
        done();
        return true;
      }
      const step = event.key === '[' ? -BRUSH_KEY_STEP : event.key === ']' ? BRUSH_KEY_STEP : 0;
      if (step === 0) return false;
      setBrush(stage, { size: brushSize(brushStep(stage.getState().brush.size) + step) });
      return true;
    };
    const down = (event: KeyboardEvent): void => {
      const { target } = event;
      if (isTextField(target) || !isNode(target) || (target !== doc.body && !book.contains(target))) return;
      if (event.key === 'Alt') stage.setState({ swapped: true });
      if (!used(event)) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const up = (event: KeyboardEvent): void => {
      if (event.key === 'Alt') stage.setState({ swapped: false });
    };
    const away = (): void => stage.setState({ swapped: false });
    doc.addEventListener('keydown', down, true);
    doc.addEventListener('keyup', up, true);
    win.addEventListener('blur', away);
    return () => {
      doc.removeEventListener('keydown', down, true);
      doc.removeEventListener('keyup', up, true);
      win.removeEventListener('blur', away);
    };
  }, [bar, stage, edit, done]);
}

function Bar({ owner }: { readonly owner: CutOwner }): React.JSX.Element | null {
  const crop = cropOf(useDraft(), owner);
  const { stage } = useBookView();
  // A square gone, or art that is no square of a page any more, has nothing to touch up.
  useEffect(() => {
    if (!crop) doneTouching(stage, true);
  }, [crop, stage]);
  return crop && <Tools crop={crop} />;
}

function Tools({ crop }: { readonly crop: Crop }): React.JSX.Element {
  const { stage, viewer } = useBookView();
  const outcome = useFigureOutcome(crop);
  const edit = useTouchUp();
  const bar = useRef<HTMLDivElement>(null);
  const keep = useCutStage(adds);
  const size = useCutStage((state) => state.brush.size);
  const undoable = useCutStage((state) => state.steps.past.length > 0) || (crop.cut?.marks?.length ?? 0) > 0;
  const marked = (crop.cut?.marks?.length ?? 0) > 0;
  const sizeId = useId();
  const done = React.useCallback((): void => {
    if (bar.current) focusPages(bar.current);
    doneTouching(stage);
  }, [stage]);
  useBrushKeys(bar, done);
  // Its page turned away, or its square taken as printed again: there is nothing left to touch up.
  const inView = crop.cut !== undefined && shownPages(viewer, usePageCount()).includes(crop.page);
  useEffect(() => {
    if (!inView) doneTouching(stage, true);
  }, [inView, stage]);
  useEffect(() => () => doneTouching(stage, true), [stage]);
  return (
    <TooltipProvider delayDuration={300}>
      <div
        ref={bar}
        className="asi-book-status asi-cut-bar"
        role="toolbar"
        aria-label={t('cut.touchUp')}
        // The focus stays on the page, whose keys go on: only the keyboard brings it here.
        onMouseDown={(event) => event.preventDefault()}
      >
        <SegmentedControl<Way>
          compact
          ariaLabel={t('cut.brush')}
          value={keep ? 'add' : 'erase'}
          options={[{ value: 'add', label: t('cut.add') }, { value: 'erase', label: t('cut.erase') }]}
          onChange={(way) => setBrush(stage, { keep: way === 'add' })}
        />
        <span className="asi-cut-bar__size">
          <span id={sizeId} hidden>{t('cut.brushSize')}</span>
          <span className="asi-cut-bar__dot" data-size="least" aria-hidden="true" />
          <Slider aria-labelledby={sizeId} value={brushStep(size)} min={0} max={100} step={1} getValueText={(step) => String(Math.round(brushSize(step)))} onValueChange={(step) => setBrush(stage, { size: brushSize(step) })} />
          <span className="asi-cut-bar__dot" aria-hidden="true" />
        </span>
        <span className="asi-cut-bar__back">
          <WhyButton variant="ghost" size="icon" label={t('cut.undo')} why={undoable ? null : t('cut.undoNothing')} onClick={() => edit({ type: 'undo' })}><Undo2 aria-hidden /></WhyButton>
          <WhyButton variant="ghost" size="icon" label={t('cut.startOver')} why={marked ? null : t('cut.undoNothing')} onClick={() => edit({ type: 'startOver' })}><RotateCcw aria-hidden /></WhyButton>
        </span>
        <Button type="button" variant="default" size="sm" onClick={done}>{t('cut.done')}</Button>
        <span className="asi-cut-bar__hint" data-gone={undoable || undefined}>{t(!keep ? 'cut.hintErase' : outcome === 'none' ? 'cut.hintFind' : 'cut.hintAdd')}</span>
      </div>
    </TooltipProvider>
  );
}

/** The one bar over the pages while a figure is touched up; the pages' status line gives it its place. */
export function TouchUpBar(): React.JSX.Element | null {
  const touching = useCutStage((state) => state.touching);
  return touching && <Bar owner={touching} />;
}
