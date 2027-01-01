import React, { useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { Mood } from '../../../../sound/soundTypes';
import { useStableCallback } from '../../../hooks/useStableCallback';
import { useMoodDrag } from './useMoodDrag';
import { useStagedList } from './useStagedList';

/** Tiles mounted at once: more than any screen shows above the fold; the rest follow in a transition (`useStagedList`). */
const FIRST_TILES = 24;

interface MoodGroupGridProps {
  moods: readonly Mood[];
  canDrag: (mood: Mood) => boolean;
  onMove: (moods: readonly Mood[], mood: Mood, index: number) => void;
  onPress: (mood: Mood) => void;
  renderCard: (
    mood: Mood,
    dragging: boolean,
    start: (mood: Mood, event: ReactPointerEvent<HTMLElement>) => void,
    press: (mood: Mood) => void,
  ) => React.ReactNode;
}

/** A folder's tiles in one grid, with a drag that moves a mood among this folder's own order. */
export function MoodGroupGrid({ moods, canDrag, onMove, onPress, renderCard }: MoodGroupGridProps): React.JSX.Element {
  const gridRef = useRef<HTMLDivElement>(null);
  const drop = useStableCallback((mood: Mood, index: number): void => onMove(moods, mood, index));
  const { shown, draggingId, start, consumeClick } = useMoodDrag(gridRef, moods, canDrag, drop);
  const press = useCallback((mood: Mood): void => {
    if (!consumeClick()) onPress(mood);
  }, [consumeClick, onPress]);
  const mounted = useStagedList(shown, FIRST_TILES);
  return (
    <div className="atlas-sound-moods__grid" ref={gridRef}>
      {mounted.map((mood) => (
        <React.Fragment key={mood.id}>
          {renderCard(mood, mood.id === draggingId, start, press)}
        </React.Fragment>
      ))}
    </div>
  );
}
