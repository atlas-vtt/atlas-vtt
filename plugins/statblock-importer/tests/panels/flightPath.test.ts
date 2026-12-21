import { describe, expect, it } from 'vitest';
import { flightFrames } from '../../src/panels/flight/flightFrames';
import { boxOf, FLIGHT_MS, fitInside, flightDuration, flightFrom, frameMotion, poseAt, travelAt, type FacePose, type Flight } from '../../src/panels/flight/flightPath';
import type { Rect } from '../../src/panels/panelGeometry';

const card: Rect = { x: 300, y: 260, width: 150, height: 194 };
const pages: Rect = { x: 700, y: 120, width: 560, height: 724.7 };
const open: Flight = { from: { rect: card, corner: 8, framed: false }, to: { rect: pages, corner: 16, framed: false }, face: { kind: 'plain' }, panel: 'to' };

const near = (actual: Rect, expected: Rect): void => {
  for (const key of ['x', 'y', 'width', 'height'] as const) expect(actual[key], key).toBeCloseTo(expected[key], 6);
};

/** Where a point of the frame lands under `motion` (CSS `translate`, then `rotate` and `scale` about the frame's centre). */
function moved(point: { x: number; y: number }, frame: Rect, motion: ReturnType<typeof frameMotion>): { x: number; y: number } {
  const cx = frame.x + frame.width / 2;
  const cy = frame.y + frame.height / 2;
  const turn = (motion.rotate * Math.PI) / 180;
  const [dx, dy] = [(point.x - cx) * motion.scale, (point.y - cy) * motion.scale];
  return { x: cx + motion.x + dx * Math.cos(turn) - dy * Math.sin(turn), y: cy + motion.y + dx * Math.sin(turn) + dy * Math.cos(turn) };
}

describe('a book\'s flight', () => {
  it('starts on its `from` box and lands on its `to` box, upright, set down, and looking like each end there', () => {
    const start = poseAt(open, 0);
    const end = poseAt(open, 1);
    near(boxOf(start), card);
    near(boxOf(end), pages);
    expect([start.rotate, start.lift, start.blend]).toEqual([0, 0, 0]);
    expect([end.rotate, end.lift, end.blend]).toEqual([expect.closeTo(0, 9), expect.closeTo(0, 9), 1]);
  });

  it('leaves quickly but without a jolt, and arrives softly', () => {
    const at = (t: number): number => travelAt(t);
    expect(at(0.02)).toBeLessThan(0.01);
    expect(at(0.2)).toBeGreaterThan(0.3);
    expect(at(0.5)).toBeGreaterThan(0.75);
    expect(at(1) - at(0.9)).toBeLessThan(0.03);
    const steps = Array.from({ length: 101 }, (_, index) => at(index / 100));
    expect(steps.every((share, index) => index === 0 || share > steps[index - 1]!)).toBe(true);
    expect([steps[0], steps[100]]).toEqual([0, 1]);
  });

  it('bows up off the straight way: it rises off one place and comes down onto the other', () => {
    const level: Flight = { ...open, to: { ...open.to, rect: { ...card, x: 1100 } } };
    const middle = poseAt(level, 0.27);
    expect(middle.y).toBeLessThan(card.y + card.height / 2 - 40);
    // Minimizing, down and to the left: the way swings out above the line between the two.
    const down: Flight = { ...open, from: open.to, to: { rect: { x: 12, y: 880, width: 84, height: 117.6 }, corner: 7.6, framed: true }, panel: 'from' };
    const a = poseAt(down, 0);
    const b = poseAt(down, 1);
    const mid = poseAt(down, 0.27);
    const chordAt = a.y + ((mid.x - a.x) * (b.y - a.y)) / (b.x - a.x);
    expect(mid.y).toBeLessThan(chordAt - 40);
  });

  it('grows evenly by ratio, a little larger as it lifts, and leans into its way', () => {
    const t = [...Array(1000).keys()].map((index) => index / 1000).find((each) => travelAt(each) >= 0.5)!;
    const middle = poseAt(open, t);
    expect(middle.lift).toBeCloseTo(1, 2);
    expect(middle.width / 1.05).toBeCloseTo(Math.sqrt(card.width * pages.width), 0);
    expect(middle.rotate).toBeGreaterThan(1.5);
    expect(poseAt({ ...open, from: open.to, to: open.from }, t).rotate).toBeLessThan(-1.5);
  });

  it('takes longer for a longer way, between the shortest and the longest flight', () => {
    expect(flightDuration({ from: open.from, to: { ...open.from } })).toBe(FLIGHT_MS.least);
    expect(flightDuration({ from: open.from, to: { ...open.to, rect: { ...pages, x: 5000 } } })).toBe(FLIGHT_MS.most);
    expect(flightDuration(open)).toBeGreaterThan(FLIGHT_MS.least);
    expect(flightDuration(open)).toBeLessThan(FLIGHT_MS.most);
  });

  it('goes on from where another flight\'s face is, leaning and lifted as it was there', () => {
    const halfway = poseAt(open, 0.3);
    const back = flightFrom(halfway, { corner: 10, framed: false }, { rect: { x: 12, y: 880, width: 84, height: 117.6 }, corner: 7.6, framed: true }, open.face, 'from');
    const start = poseAt(back, 0);
    near(boxOf(start), boxOf(halfway));
    expect(start.rotate).toBeCloseTo(halfway.rotate, 9);
    expect(start.lift).toBeCloseTo(halfway.lift, 9);
    near(boxOf(poseAt(back, 1)), back.to.rect);
    expect(poseAt(back, 1).rotate).toBeCloseTo(0, 9);
  });
});

describe('where a cover stands on pages', () => {
  it('is the largest box of its shape in their middle', () => {
    near(fitInside({ x: 0, y: 0, width: 1000, height: 500 }, 0.5), { x: 375, y: 0, width: 250, height: 500 });
    near(fitInside({ x: 10, y: 20, width: 300, height: 900 }, 0.75), { x: 10, y: 270, width: 300, height: 400 });
    near(fitInside({ x: 10, y: 20, width: 300, height: 400.6 }, 0.75), { x: 10, y: 20, width: 300, height: 400.6 });
  });
});

describe('the panel\'s frame in a flight', () => {
  it('lays its pages on the face wherever the face is, turned with it, its own shape kept', () => {
    const frame: Rect = { x: 660, y: 40, width: 640, height: 860 };
    for (const t of [0, 0.2, 0.5, 1]) {
      const pose: FacePose = poseAt(open, t);
      const motion = frameMotion(frame, pages, pose);
      const centre = moved({ x: pages.x + pages.width / 2, y: pages.y + pages.height / 2 }, frame, motion);
      expect(centre.x).toBeCloseTo(pose.x, 6);
      expect(centre.y).toBeCloseTo(pose.y, 6);
      expect(motion.scale * pages.width).toBeCloseTo(pose.width, 0);
      expect(motion.rotate).toBe(pose.rotate);
    }
    const landed = frameMotion(frame, pages, poseAt(open, 1));
    expect([landed.x, landed.y, landed.scale]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 6), expect.closeTo(1, 9)]);
  });
});

describe('a flight\'s keyframes', () => {
  const size = { width: pages.width, height: pages.height };
  const placeOf = (frame: Keyframe): Rect => {
    const [tx, ty] = String(frame.translate).split(' ').map(parseFloat) as [number, number];
    const [sx, sy] = String(frame.scale).split(' ').map(parseFloat) as [number, number];
    const [w, h] = [size.width * sx, size.height * sy];
    return { x: tx + (size.width - w) / 2, y: ty + (size.height - h) / 2, width: w, height: h };
  };

  it('put the face on its `from` box first and on its `to` box last, the picture never squeezed', () => {
    const frames = flightFrames({ ...open, face: { kind: 'cover', src: 'app://cover.png' } }, size, null);
    const first = placeOf(frames.face[0]!);
    const last = placeOf(frames.face.at(-1)!);
    for (const [actual, expected] of [[first, card], [last, pages]] as const) {
      for (const key of ['x', 'y', 'width', 'height'] as const) expect(actual[key]).toBeCloseTo(expected[key], 1);
    }
    for (const [index, frame] of frames.face.entries()) {
      const [sx, sy] = String(frame.scale).split(' ').map(parseFloat) as [number, number];
      const [px, py] = String(frames.picture[index]!.scale).split(' ').map(parseFloat) as [number, number];
      expect(sx * px).toBeCloseTo(sy * py, 3);
    }
    expect(frames.frame).toBeNull();
  });

  it('show a face whole all the way, coming out of a panel, where it replaces its page at once, or going into one', () => {
    const minimize = flightFrames({ ...open, from: open.to, to: open.from, panel: 'from' }, size, { box: pages, pages });
    expect(minimize.body.every((frame) => frame.opacity === 1)).toBe(true);
    expect(minimize.frame?.some((frame) => 'opacity' in frame), 'the panel fading under the face').toBe(false);
    expect(flightFrames(open, size, null).body.every((frame) => frame.opacity === 1)).toBe(true);
  });
});
