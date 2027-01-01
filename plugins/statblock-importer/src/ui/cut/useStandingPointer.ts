import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { PagePoint } from '../../read/spreads';
import { useBookView } from '../scan/book/BookContext';
import type { StandingFigure } from './cutStage';
import { figureUnder } from './standingFigures';

/** The pointer rests on a figure this long before it shows: passing over a page lights nothing. */
const REST_MS = 70;

/** The figure of the page a click would take, shown while a mouse or pen rests on it. */
export interface StandingPointer {
  readonly over: StandingFigure | null;
  readonly move: (event: React.PointerEvent, at: () => PagePoint) => void;
  readonly leave: () => void;
}

export function useStandingPointer(page: number): StandingPointer {
  const { stage } = useBookView();
  const [over, setOver] = useState<StandingFigure | null>(null);
  const under = useRef<StandingFigure | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const show = (figure: StandingFigure | null): void => {
    if (under.current === figure) return;
    under.current = figure;
    window.clearTimeout(timer.current);
    setOver(null);
    if (figure) timer.current = window.setTimeout(() => setOver(figure), REST_MS);
  };
  return {
    over,
    move: (event, at) => {
      if (event.pointerType !== 'touch' && !stage.getState().pointing) stage.setState({ pointing: true });
      // Over a token's square, its buttons or the brush the pointer is theirs.
      if (event.pointerType === 'touch' || event.target !== event.currentTarget) show(null);
      else show(figureUnder(stage.getState().standing.get(page) ?? [], at()));
    },
    leave: () => show(null),
  };
}
