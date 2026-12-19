import { describe, expect, it } from 'vitest';
import type { Point } from '../../types/visionTypes';
import { MAX_HOLES, MAX_STROKE_POINTS, type DrawingAnnotation, type DrawingInput } from '../annotationTypes';
import { readDrawing } from '../annotationList';
import { cleanFillsWritten } from '../cleanFills';
import { cutBySweep, erased, type EraseSweep } from '../eraseCut';
import { inFill } from '../lineMath';
import { rectanglePoints } from '../shapeOutlines';
import { distanceToPath, drawing, seeded } from './annotationKit';

const RADIUS = 17.5;
const FILL_PRECISION = 0.25;

/** The moves of an eraser that carves a wavy corridor from `from` to `to`, a pointer move every `stride` pixels. */
function corridor(from: Point, to: Point, stride: number, wave: number): EraseSweep[] {
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.round(length / stride));
  const acrossX = -(to.y - from.y) / length;
  const acrossY = (to.x - from.x) / length;
  const at = (step: number): Point => {
    const along = step / steps;
    const off = Math.sin(step * 0.9) * wave;
    return { x: from.x + (to.x - from.x) * along + acrossX * off, y: from.y + (to.y - from.y) * along + acrossY * off };
  };
  return Array.from({ length: steps }, (_, step) => ({ points: [at(step), at(step + 1)], radius: RADIUS }));
}

/** `piece` as the store writes it and the reader reads it back: a copy that is known to be as clean as the piece was. */
function written(piece: DrawingInput, id: string): DrawingAnnotation {
  const record = { ...piece, id, kind: 'drawing' as const, timestamp: 1, points: piece.points.map((point) => ({ ...point })), ...(piece.holes && { holes: piece.holes.map((hole) => hole.map((point) => ({ ...point }))) }) };
  cleanFillsWritten([piece], [id], { [id]: record });
  const read = readDrawing(id, record);
  if (!read) throw new Error('A cut left a piece the reader does not read');
  return read;
}

describe('the eraser on a large fill', () => {
  it('writes no piece the reader would not read whole, and says so', () => {
    // A ring of dabs, each a hole of its own: one more than a drawing's holes may be.
    const room = drawing({ id: 'room', type: 'rectangle', points: rectanglePoints({ x: 0, y: 0 }, { x: 2000, y: 2000 }), width: 0, fill: 'solid' });
    let fill = room;
    let refused = 0;
    for (let i = 0; i < MAX_HOLES + 40; i++) {
      const sweep = { points: [{ x: 60 + (i % 20) * 90, y: 60 + Math.floor(i / 20) * 90 }], radius: RADIUS };
      const result = cutBySweep(fill, sweep, false);
      expect(result).not.toBe('untouched');
      if (result === 'full') {
        refused++;
        // The drawing stays as it was, for every caller.
        expect(erased(fill, sweep, false)).toBe('untouched');
        continue;
      }
      expect(result).toHaveLength(1);
      fill = written((result as DrawingInput[])[0]!, `room${i}`);
      // What was written is read back whole: no hole is dropped by the reader.
      expect(fill.holes).toHaveLength((result as DrawingInput[])[0]!.holes!.length);
    }
    expect(fill.holes).toHaveLength(MAX_HOLES);
    expect(refused).toBe(40);
    // A whole-drawing eraser still takes it.
    expect(cutBySweep(fill, { points: [{ x: 1900, y: 1900 }], radius: RADIUS }, true)).toEqual([]);
  });

  it('refuses a cut whose outline has more points than a drawing may', () => {
    // A saw: its teeth leave room for six more points, and a dab into its back needs more for its arc.
    const teeth = MAX_STROKE_POINTS - 10;
    const saw: Point[] = Array.from({ length: teeth + 1 }, (_, i) => ({ x: i * 2, y: i % 2 ? 10 : 0 }));
    const comb = drawing({ type: 'line', points: [...saw, { x: teeth * 2, y: -200 }, { x: 0, y: -200 }, { x: 0, y: 0 }], width: 0, fill: 'solid' });
    expect(comb.points.length).toBeLessThan(MAX_STROKE_POINTS);
    expect(cutBySweep(comb, { points: [{ x: 300, y: -200 }], radius: RADIUS }, false)).toBe('full');
    expect(cutBySweep(comb, { points: [{ x: 300, y: -500 }], radius: RADIUS }, false)).toBe('untouched');
  });

  it('cuts a carved fill as it cuts a plain one: what lies beyond the sweep stays, in pieces that do not overlap', () => {
    const random = seeded(17);
    const room = drawing({ id: 'room', type: 'rectangle', points: rectanglePoints({ x: 0, y: 0 }, { x: 900, y: 700 }), width: 0, fill: 'soft' });
    const moves = [
      ...corridor({ x: -30, y: 200 }, { x: 600, y: 220 }, 9, 5),
      ...corridor({ x: 300, y: 400 }, { x: 700, y: 400 }, 9, 5),
      ...corridor({ x: 700, y: 400 }, { x: 700, y: 600 }, 9, 5),
      ...corridor({ x: 700, y: 600 }, { x: 300, y: 600 }, 9, 5),
      ...corridor({ x: 300, y: 600 }, { x: 300, y: 400 }, 9, 5),
      ...corridor({ x: 450, y: 100 }, { x: 460, y: 660 }, 9, 5),
    ];
    let pieces: DrawingAnnotation[] = [room];
    for (const [index, move] of moves.entries()) {
      pieces = pieces.flatMap((piece, at) => {
        const result = cutBySweep(piece, move, false);
        expect(result).not.toBe('full');
        return result === 'untouched' || result === 'full' ? [piece] : result.map((left, part) => written(left, `p${index}-${at}-${part}`));
      });
    }
    // The loop closed off an island, and the last corridor cut through it.
    expect(pieces.length).toBeGreaterThan(2);
    for (let i = 0; i < 6000; i++) {
      const point = { x: -20 + random() * 940, y: -20 + random() * 740 };
      const clear = Math.min(...moves.map((move) => distanceToPath(point, move.points) - move.radius));
      // Every move's cut lies within the grid's precision of its sweep's edge; a point that near to one, or to the room's, is not asked.
      if (Math.abs(clear) < 2 * FILL_PRECISION || distanceToPath(point, room.points) < FILL_PRECISION) continue;
      const holding = pieces.filter((piece) => inFill(point, piece.points, piece.holes));
      expect(holding).toHaveLength(inFill(point, room.points, []) && clear > 0 ? 1 : 0);
    }
  });
});
