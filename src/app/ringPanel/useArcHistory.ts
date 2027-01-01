import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { DEFAULT_MAP_HOTKEYS, matchesHotkey } from '../keyboard/mapHotkeys';
import { isTextEntryTarget } from '../keyboard/textEntry';
import { SettingsService } from '../services/SettingsService';
import type { OverArc } from '../tokenLooks/overArc';
import { useOptionalApp } from './creatorCards';

export interface ArcHistory {
  /** A drag, a stroke or a press that may change the arc begins: what it changes is one step. */
  readonly begin: () => void;
  readonly change: (arc: OverArc) => void;
  readonly undo: () => void;
  readonly redo: () => void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

const same = (a: OverArc, b: OverArc): boolean => JSON.stringify([a.at, a.width, a.erasures ?? []]) === JSON.stringify([b.at, b.width, b.erasures ?? []]);

/** The arc before the last stroke it holds, for one opened again whose steps are not known any more; null without strokes. */
function withoutLastStroke({ at, width, erasures = [] }: OverArc): OverArc | null {
  if (erasures.length === 0) return null;
  return erasures.length > 1 ? { at, width, erasures: erasures.slice(0, -1) } : { at, width };
}

/**
 * The steps of setting one token's overflow area, while it is being set: its handles moved, strokes erased, all of it
 * restored. The map's own keys for undo and redo go through them, wherever in the window of `root` the focus is.
 */
export function useArcHistory(root: RefObject<HTMLElement | null>, arc: OverArc, onChange: (arc: OverArc) => void): ArcHistory {
  const [{ past, future }, setSteps] = useState<{ past: readonly OverArc[]; future: readonly OverArc[] }>({ past: [], future: [] });
  // What the arc was as the step under way began, until it changes it.
  const began = useRef<OverArc | null>(null);

  const begin = useCallback((): void => { began.current = arc; }, [arc]);
  const change = useCallback((next: OverArc): void => {
    const before = began.current;
    began.current = null;
    if (before) setSteps((steps) => ({ past: [...steps.past, before], future: [] }));
    onChange(next);
  }, [onChange]);

  // A step taken back while it was made, as a stroke a second finger ended, left nothing to undo.
  const real = past.findLastIndex((step) => !same(step, arc));
  const before = past[real] ?? withoutLastStroke(arc);
  const after = future.at(-1);
  const undo = useCallback((): void => {
    if (!before) return;
    setSteps((steps) => ({ past: steps.past.slice(0, Math.max(0, real)), future: [...steps.future, arc] }));
    onChange(before);
  }, [before, real, arc, onChange]);
  const redo = useCallback((): void => {
    if (!after) return;
    setSteps((steps) => ({ past: [...steps.past, arc], future: steps.future.slice(0, -1) }));
    onChange(after);
  }, [after, arc, onChange]);

  const app = useOptionalApp();
  const latest = useRef({ undo, redo });
  useEffect(() => { latest.current = { undo, redo }; }, [undo, redo]);
  useEffect(() => {
    const win = root.current?.win;
    if (!win) return undefined;
    // Nothing is undone under a stroke or a drag that goes on.
    let pressed = 0;
    const down = (event: PointerEvent): void => { pressed = event.buttons; };
    const up = (event: PointerEvent): void => { pressed = event.type === 'pointercancel' ? 0 : event.buttons; };
    const key = (event: KeyboardEvent): void => {
      const keys = (app && SettingsService.forApp(app)?.getHotkeys()) ?? DEFAULT_MAP_HOTKEYS;
      const back = matchesHotkey(event, keys.undo, true);
      if (!back && !matchesHotkey(event, keys.redo, true) && !matchesHotkey(event, keys.redoAlt, true)) return;
      if (isTextEntryTarget(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (pressed) return;
      if (back) latest.current.undo();
      else latest.current.redo();
    };
    win.addEventListener('pointerdown', down, true);
    win.addEventListener('pointerup', up, true);
    win.addEventListener('pointercancel', up, true);
    win.addEventListener('keydown', key, true);
    return () => {
      win.removeEventListener('pointerdown', down, true);
      win.removeEventListener('pointerup', up, true);
      win.removeEventListener('pointercancel', up, true);
      win.removeEventListener('keydown', key, true);
    };
  }, [root, app]);

  return { begin, change, undo, redo, canUndo: before !== null && before !== undefined, canRedo: after !== undefined };
}
