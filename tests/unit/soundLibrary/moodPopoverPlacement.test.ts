import { describe, expect, it } from 'vitest';
import { placeUnderTile, POPOVER_GAP, POPOVER_MARGIN } from '../../../src/app/react/components/dm-screen/sound/moodPopoverPlacement';
import { MOOD_CREST_GROUPS, moodCrestPath, readMoodIcon } from '../../../src/app/soundLibrary/moodLook';

const view = { width: 1200, height: 800 };
const size = { width: 340, height: 400 };

describe('where the mood popover stands', () => {
  it('hangs under its tile, centred on it, the caret under the tile\'s middle', () => {
    const place = placeUnderTile({ left: 400, top: 100, width: 200, height: 80 }, size, view);
    expect(place).toEqual({ left: 330, top: 180 + POPOVER_GAP, side: 'below', caret: 170, maxHeight: null });
  });

  it('starts at its tile\'s left edge where it is told to, and still ends inside the window', () => {
    expect(placeUnderTile({ left: 400, top: 100, width: 600, height: 80 }, size, view, true, true).left).toBe(400);
    expect(placeUnderTile({ left: 1000, top: 100, width: 150, height: 80 }, size, view, true, true).left).toBe(view.width - POPOVER_MARGIN - size.width);
  });

  it('stands above a tile near the window\'s foot, where there is more room', () => {
    const place = placeUnderTile({ left: 400, top: 600, width: 200, height: 80 }, size, view);
    expect(place.side).toBe('above');
    expect(place.top).toBe(600 - POPOVER_GAP - size.height);
  });

  it('slides a popover that cannot scroll back into the window, over its tile', () => {
    const place = placeUnderTile({ left: 400, top: 500, width: 200, height: 80 }, { width: 340, height: 700 }, view);
    expect(place.side).toBe('above');
    expect(place.top).toBe(POPOVER_MARGIN);
    expect(place.maxHeight).toBeNull();
  });

  it('cuts one that scrolls to the room on its side, so it never covers its tile', () => {
    const tile = { left: 400, top: 500, width: 200, height: 80 };
    const above = placeUnderTile(tile, { width: 340, height: 700 }, view, true);
    expect(above).toMatchObject({ side: 'above', top: POPOVER_MARGIN, maxHeight: 500 - POPOVER_GAP - POPOVER_MARGIN });
    expect(above.top + (above.maxHeight ?? 0)).toBe(tile.top - POPOVER_GAP);
    const below = placeUnderTile({ ...tile, top: 100 }, { width: 340, height: 700 }, view, true);
    expect(below).toMatchObject({ side: 'below', top: 180 + POPOVER_GAP, maxHeight: 800 - POPOVER_MARGIN - 180 - POPOVER_GAP });
    // One that fits keeps its height.
    expect(placeUnderTile(tile, size, view, true).maxHeight).toBeNull();
  });

  it('keeps inside the window at its edges, with the caret still under the tile but clear of the corners', () => {
    const place = placeUnderTile({ left: 0, top: 100, width: 40, height: 80 }, size, view);
    expect(place.left).toBe(POPOVER_MARGIN);
    expect(place.caret).toBe(28);
  });
});

describe('mood crests', () => {
  it('offer every crest once, each with a glyph', () => {
    const ids = MOOD_CREST_GROUPS.flatMap((group) => group.crests.map((crest) => crest.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(moodCrestPath(id)).toMatch(/^M/);
  });

  it('leave out what fits no table, and still read an older mood\'s pin icon', () => {
    const ids = new Set(MOOD_CREST_GROUPS.flatMap((group) => group.crests.map((crest) => crest.id)));
    expect(ids.has('desk')).toBe(false);
    expect(readMoodIcon('desk')).toBe('desk');
    expect(readMoodIcon('ghost')).toBe('ghost');
    expect(readMoodIcon('nonsense')).toBeUndefined();
  });
});
