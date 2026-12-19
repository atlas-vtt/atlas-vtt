import { describe, expect, it } from 'vitest';
import { initialViewer, viewerReducer, type ViewerAction, type ViewerState } from '../../src/ui/scan/book/viewerState';

function after(...actions: ViewerAction[]): ViewerState {
  return actions.reduce(viewerReducer, initialViewer(2));
}

describe('pointing at a value on the page', () => {
  it('arms the page for the value, shows its statblock and lights the value; a drag let go, Escape, an answer to that value or a turn of the spread lets go', () => {
    const armed = after({ type: 'point', statblockId: 'statblock-2', key: 'speed' });
    expect([armed.tool, armed.shown, armed.field]).toEqual([{ kind: 'point', statblockId: 'statblock-2', key: 'speed', drag: null, by: 'user' }, 'statblock-2', { statblockId: 'statblock-2', key: 'speed' }]);
    const dragging = viewerReducer(armed, { type: 'dragStart', page: 2, at: { x: 10, y: 10 } });
    expect(viewerReducer(dragging, { type: 'cancel' }).tool).toEqual(armed.tool);
    expect(viewerReducer(dragging, { type: 'dragEnd' }).tool).toEqual({ kind: 'browse' });
    expect(viewerReducer(armed, { type: 'cancel' }).tool).toEqual({ kind: 'browse' });
    expect(viewerReducer(armed, { type: 'goto', page: 6, pageCount: 10 }).tool).toEqual({ kind: 'browse' });
    expect(viewerReducer(armed, { type: 'answered', statblockId: 'statblock-2', key: 'speed' }).tool).toEqual({ kind: 'browse' });
    expect(viewerReducer(armed, { type: 'answered', statblockId: 'statblock-2', key: 'name' })).toBe(armed);
  });

  it('keeps a value\'s card until Escape puts it away or the spread turns', () => {
    const card = { statblockId: 'statblock-2', key: 'speed', followUp: { kind: 'no-text' } } as const;
    const shown = after({ type: 'card', card });
    expect(shown.card).toEqual(card);
    expect(viewerReducer(shown, { type: 'cancel' }).card).toBeNull();
    expect(viewerReducer(shown, { type: 'goto', page: 6, pageCount: 10 }).card).toBeNull();
  });
});
