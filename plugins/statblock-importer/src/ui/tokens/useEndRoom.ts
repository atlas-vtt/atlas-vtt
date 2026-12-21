import { useEffect } from 'react';
import { usePanel } from '../panel/PanelContext';

/** The token panel's width beside the pages: the grid's column for it (`$side-width` in `_reader.scss`). */
export const END_PANEL_PX = 264;

/**
 * While a tool's panel stands beside the pages (`beside`), a floating panel grows to the right by its width where the
 * view has the room, so the pages stay where they are, and gives it back as the panel goes: from the box it has then,
 * so a size the GM gave it meanwhile is kept, less the panel. Where the view has no room it stays, and the pages make
 * room as they do for the side panel.
 */
export function useEndRoom(beside: boolean): void {
  const { widen, canWiden } = usePanel();
  useEffect(() => {
    if (!beside || !canWiden(END_PANEL_PX, 'start')) return undefined;
    widen(END_PANEL_PX, 'start');
    return () => void widen(-END_PANEL_PX, 'start');
  }, [beside, widen, canWiden]);
}
