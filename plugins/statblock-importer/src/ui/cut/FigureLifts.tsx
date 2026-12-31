import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Crop } from '../../scanJob/book/bookDraft';
import type { Figure } from '../../tokens/Figures';
import { useBookSession } from '../panel/PanelContext';
import type { PageSize } from '../read/placed';
import { useBookView, useDraft } from '../scan/book/BookContext';
import { arrived, cropOf, unframe } from './cutStage';
import { Lift, type LiftPlan, type LiftTarget } from './Lift';
import { letGo, liftPictures } from './liftPictures';
import { useCutStage } from './useCut';

/** Where a figure lands: its picture in the token list, else the button of a closed list; nowhere while a token is open in the list's place. */
function targetIn(shell: HTMLElement, id: string): LiftTarget | null {
  const ring = shell.querySelector<HTMLElement>(`[data-token="${CSS.escape(id)}"] .asi-book-token-art`);
  if (ring?.closest('[data-away]')) return null;
  const row = ring?.querySelector('.asi-book-token-art__picture')?.getBoundingClientRect();
  const list = shell.querySelector('.asi-token-list')?.getBoundingClientRect();
  if (row && list && row.top < list.bottom && row.bottom > list.top) return { box: row, ring };
  const button = shell.querySelector('.asi-token-sheet-button')?.getBoundingClientRect();
  if (!button) return null;
  const side = button.height * 0.8;
  return { box: { left: button.left + (button.width - side) / 2, top: button.top + (button.height - side) / 2, width: side, height: side }, ring: null };
}

/** The lift of `crop`'s figure from where its square stands on the screen; `null` where the pages do not show it. */
async function planOf(shell: HTMLElement, id: string, crop: Crop, page: PageSize, figure: Figure, signal: AbortSignal): Promise<LiftPlan | null> {
  const element = shell.querySelector(`[data-square-of="${CSS.escape(`token:${id}`)}"]`);
  const square = element?.getBoundingClientRect();
  const view = element?.closest('.asi-book-spread')?.getBoundingClientRect();
  if (!square || !view || square.width < 1) return null;
  const origin = shell.getBoundingClientRect();
  const { win } = shell;
  const pause = (): Promise<void> => new Promise((resolve) => void win.requestAnimationFrame(() => resolve()));
  const pictures = await liftPictures({ figure, rect: crop.rect, page, square, view, ratio: win.devicePixelRatio }, pause, signal);
  return pictures && { id, pictures, square, origin };
}

interface Shown {
  readonly plan: LiftPlan;
  readonly lit: boolean;
  readonly aside: boolean;
}

/**
 * The figures of tokens just drawn, each lifted off its page into the list once it is found. Nothing waits for one: the
 * pages turned, zoomed or scrolled, or the next square begun, put aside what still stands on them, and a square drawn
 * meanwhile keeps the pages to itself.
 */
export function FigureLifts(): React.JSX.Element {
  const { stage, viewer } = useBookView();
  const { figures, document } = useBookSession();
  const draft = useDraft();
  const arriving = useCutStage((state) => state.arriving);
  const touching = useCutStage((state) => state.touching !== null);
  const [shell, setShell] = useState<HTMLElement | null>(null);
  const [shown, setShown] = useState<readonly Shown[]>([]);
  const busy = useRef(false);
  busy.current = touching || viewer.edit !== null || (viewer.tool.kind !== 'browse' && viewer.tool.drag !== null);
  // A token removed gives its id to the next one drawn: a figure is known by its square too.
  const looking = useRef(new Map<string, { readonly crop: Crop; readonly controller: AbortController }>());
  const tokens = useRef(draft);
  tokens.current = draft;

  useEffect(() => {
    if (!shell || !figures) return;
    for (const id of looking.current.keys()) if (!arriving.includes(id)) looking.current.delete(id);
    for (const id of arriving) {
      const crop = cropOf(tokens.current, { kind: 'token', id });
      const before = looking.current.get(id);
      if (before && before.crop === crop) continue;
      before?.controller.abort();
      if (!crop?.cut) {
        arrived(stage, id);
        continue;
      }
      const controller = new AbortController();
      looking.current.set(id, { crop, controller });
      figures.use(crop, async (figure) => {
        const plan = figure && !busy.current ? await planOf(shell, id, crop, document.pageSize(crop.page), figure, controller.signal) : null;
        unframe(stage, crop);
        if (plan && (busy.current || controller.signal.aborted)) letGo(plan.pictures);
        if (controller.signal.aborted) return;
        if (plan && !busy.current) setShown((before) => [...before, { plan, lit: true, aside: false }]);
        else arrived(stage, id);
      }, controller.signal).catch((error: unknown) => {
        unframe(stage, crop);
        if (controller.signal.aborted) return;
        arrived(stage, id);
        console.error('[Atlas Books] A figure could not be cut out', error);
      });
    }
  }, [arriving, figures, document, shell, stage]);
  // What is looked for or shown when the tool goes shows nowhere any more.
  useEffect(() => {
    const all = looking.current;
    return () => {
      for (const { controller } of all.values()) controller.abort();
      all.clear();
      stage.setState({ arriving: [], framed: null, lit: [] });
    };
  }, [stage]);
  // Before the first frame of the show, whose figure stands where its page's was.
  useLayoutEffect(() => {
    const lit = shown.flatMap((each) => (each.lit ? [each.plan.id] : []));
    if (lit.join() !== stage.getState().lit.join()) stage.setState({ lit });
  }, [stage, shown]);

  const change = useCallback((id: string, to: Partial<Shown>): void => setShown((before) => (before.some((each) => each.plan.id === id) ? before.map((each) => (each.plan.id === id ? { ...each, ...to } : each)) : before)), []);
  const { page, layout, zoom } = viewer;
  const putAside = useCallback((onlyLit: boolean): void => setShown((before) => (before.some((each) => !each.aside && (each.lit || !onlyLit)) ? before.map((each) => (each.lit || !onlyLit ? { ...each, aside: true } : each)) : before)), []);
  useEffect(() => {
    putAside(false);
    stage.setState({ framed: null });
  }, [page, layout, zoom, touching, putAside, stage]);
  useEffect(() => {
    if (!shell) return undefined;
    const win = shell.ownerDocument.defaultView;
    const onPages = (event: Event): boolean => (event.target as Partial<Element> | null)?.closest?.('.asi-book-spread') != null;
    const moved = (event: Event): void => {
      if (onPages(event)) putAside(false);
    };
    const pressed = (event: Event): void => {
      if (onPages(event)) putAside(true);
    };
    const resized = (): void => putAside(false);
    shell.addEventListener('wheel', moved, { capture: true, passive: true });
    shell.addEventListener('scroll', moved, { capture: true, passive: true });
    shell.addEventListener('pointerdown', pressed, true);
    win?.addEventListener('resize', resized);
    return () => {
      shell.removeEventListener('wheel', moved, true);
      shell.removeEventListener('scroll', moved, true);
      shell.removeEventListener('pointerdown', pressed, true);
      win?.removeEventListener('resize', resized);
    };
  }, [shell, putAside]);

  return (
    <>
      <span ref={(element) => { if (element) setShell(element.closest<HTMLElement>('.asi-scan')); }} hidden />
      {/* One element of the shell for all of them: one that came into the shell itself has the browser style all of the shell anew. */}
      {shell && createPortal(<div className="asi-cut-lifts">{shown.map(({ plan, aside }) => (
        <Lift
          key={plan.id}
          plan={plan}
          aside={aside}
          target={(id) => targetIn(shell, id)}
          onLeave={() => change(plan.id, { lit: false })}
          onLand={() => arrived(stage, plan.id)}
          onDone={() => setShown((before) => before.filter((each) => each.plan !== plan))}
        />
      ))}</div>, shell)}
    </>
  );
}
