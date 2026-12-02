import { describe, expect, it } from 'vitest';
import type { FogCanvasFrame } from '../../src/app/pixi/fog/fogChangedRect';
import { changedOnCanvas, strokeShapes, type DrawnFog } from '../../src/app/pixi/fog/fogDrawn';
import type { FogBrushStroke } from '../../src/app/types/fogTypes';
import { fogRectangle } from '../helpers/fogOperations';

/** A map of 1000 by 800 with the canvas' 200 px of room around it, at half resolution. */
const frame: FogCanvasFrame = { bounds: { x: -200, y: -200, width: 1400, height: 1200 }, scale: 0.5, width: 700, height: 600, reach: 0, map: { x: 0, y: 0, width: 1000, height: 800 } };
const WHOLE = { x: 0, y: 0, width: 700, height: 600 };
const hall = fogRectangle({ id: 'hall', x: 0, y: 0, width: 1000, height: 800 });
const room = fogRectangle({ id: 'room', x: 100, y: 200, width: 300, height: 100, isErasing: true });
const brush = (points: FogBrushStroke['points'], isErasing = false): FogBrushStroke =>
  ({ id: '__preview__', kind: 'fog', type: 'brush', timestamp: 3, isErasing, brushRadius: 20, points });
const drawn = (changes: Partial<DrawnFog> = {}): DrawnFog => ({ fog: { hall }, key: 'maps/a.atlasmap', stroke: [], frame, ...changes });

describe('the part of the fog\'s canvas drawn anew', () => {
  it('is the whole canvas where what it holds is not known', () => {
    expect(changedOnCanvas(null, drawn())).toEqual(WHOLE);
  });

  it('is nothing where the picture is the one the canvas holds', () => {
    expect(changedOnCanvas(drawn(), drawn())).toBeNull();
    expect(changedOnCanvas(drawn({ fog: { hall, room } }), drawn({ fog: { hall, room } }))).toBeNull();
  });

  it('is the box around an operation added or taken away, with its rim', () => {
    expect(changedOnCanvas(drawn(), drawn({ fog: { hall, room } }))).toEqual({ x: 147, y: 197, width: 156, height: 56 });
    expect(changedOnCanvas(drawn({ fog: { hall, room } }), drawn())).toEqual({ x: 147, y: 197, width: 156, height: 56 });
  });

  it('is the same box for a rectangle of negative size as for the same rectangle drawn from its other corner', () => {
    const flipped = fogRectangle({ id: 'room', x: 400, y: 300, width: -300, height: -100, isErasing: true });
    expect(changedOnCanvas(drawn(), drawn({ fog: { hall, room: flipped } }))).toEqual({ x: 147, y: 197, width: 156, height: 56 });
  });

  it('holds the stroke drawn before and the stroke drawn now, which may lie apart', () => {
    const first = brush([{ x: 500, y: 500 }]);
    const moved = { ...first, offsetX: 200 };
    // The stroke at 480..520 and at 680..720, in canvas pixels 337..357 and 437..457, with a rim of 3
    expect(changedOnCanvas(drawn({ stroke: [first] }), drawn({ stroke: [moved] }))).toEqual({ x: 337, y: 337, width: 126, height: 26 });
    // A stroke gone, with the fog it left committed in the same place
    const left = fogRectangle({ id: 'left', x: 480, y: 480, width: 40, height: 40 });
    expect(changedOnCanvas(drawn({ stroke: [first] }), drawn({ fog: { hall, left } }))).toEqual({ x: 337, y: 337, width: 26, height: 26 });
  });

  it('grows with the edge, which carries a change as far as it reaches', () => {
    const soft = { ...frame, reach: 30 };
    expect(changedOnCanvas(drawn({ frame: soft }), drawn({ frame: soft, fog: { hall, room } }))).toEqual({ x: 132, y: 182, width: 186, height: 86 });
  });

  it('is the whole canvas where the picture is drawn otherwise: another edge, map, canvas or scene', () => {
    const other: Array<Partial<DrawnFog>> = [
      { frame: { ...frame, reach: 30 } },
      { frame: { ...frame, map: { x: 0, y: 0, width: 1004, height: 800 } } },
      { frame: { ...frame, map: null } },
      { frame: { ...frame, scale: 0.25, width: 350, height: 300 } },
      { key: 'maps/a.atlasmap#cellar' },
    ];
    for (const changes of other) {
      expect(changedOnCanvas(drawn(), drawn(changes))).toEqual({ x: 0, y: 0, width: drawn(changes).frame.width, height: drawn(changes).frame.height });
      expect(changedOnCanvas(drawn(changes), drawn())).toEqual(WHOLE);
    }
  });

  it('is the whole canvas where an operation cannot be placed', () => {
    const broken = fogRectangle({ id: 'broken', x: Number.NaN });
    expect(changedOnCanvas(drawn(), drawn({ fog: { hall, broken } }))).toEqual(WHOLE);
    expect(changedOnCanvas(drawn(), drawn({ stroke: [brush([{ x: Number.POSITIVE_INFINITY, y: 0 }])] }))).toEqual(WHOLE);
  });
});

describe('a stroke\'s shapes', () => {
  it('are its operation, its operations, or none', () => {
    const one = brush([{ x: 1, y: 2 }]);
    expect(strokeShapes(one)).toEqual([one]);
    expect(strokeShapes([one, one])).toEqual([one, one]);
    expect(strokeShapes(undefined)).toEqual([]);
  });
});
