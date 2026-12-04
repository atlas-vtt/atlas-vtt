import { describe, expect, it } from 'vitest';
import { DriftTrack, loopTime, MapMotionClock, MOTION_LOOP, PATTERN_TILE } from '../../src/app/pixi/utils/mapMotion';

const seen = (): boolean => true;
const unseen = (): boolean => false;

/** A clock playing, ticked from 0 ms at 60 display frames a second for `frames` frames; how many frames were due. */
function played(clock: MapMotionClock, frames: number, fps = 30, from = 0): number {
  let due = 0;
  for (let frame = 0; frame < frames; frame++) if (clock.tick(from + (frame * 1000) / 60, fps, seen)) due++;
  return due;
}

/** The step from `before` to `after` along a drift that wraps at `PATTERN_TILE`: whole tiles do not count. */
const stepAcross = (before: number, after: number): number => ((((after - before) % PATTERN_TILE) + PATTERN_TILE * 1.5) % PATTERN_TILE) - PATTERN_TILE / 2;

describe('the clock moving map art plays by', () => {
  it('shows a first frame at once and then one in every slot of its rate', () => {
    const clock = new MapMotionClock();
    clock.setMode('play');
    expect(clock.tick(1005, 30, seen)).toBe(true);
    expect(clock.tick(1021, 30, seen)).toBe(false);
    expect(clock.tick(1038, 30, seen)).toBe(true);
    // Fifteen a second: every second slot of the map's animation clock.
    const slow = new MapMotionClock();
    slow.setMode('play');
    const due = [5, 22, 38, 55, 72, 88, 105, 122, 138].map((now) => slow.tick(now, 15, seen));
    expect(due).toEqual([true, false, false, false, true, false, false, false, true]);
  });

  it('shows as many frames a second as the quality gives it: 30, 15 or 10', () => {
    for (const fps of [30, 15, 10]) {
      const clock = new MapMotionClock();
      clock.setMode('play');
      const due = played(clock, 600, fps);
      expect(due, `${fps} a second`).toBeGreaterThanOrEqual(fps * 10 - 1);
      expect(due, `${fps} a second`).toBeLessThanOrEqual(fps * 10 + 1);
    }
  });

  it('counts the time between ticks, a stalled window by a tenth of a second at most', () => {
    const clock = new MapMotionClock();
    clock.setMode('play');
    clock.tick(0, 30, seen);
    clock.tick(50, 30, seen);
    expect(clock.seconds).toBeCloseTo(0.05, 9);
    clock.tick(5050, 30, seen);
    expect(clock.seconds).toBeCloseTo(0.15, 9);
    // A clock that went back counts nothing.
    clock.tick(5000, 30, seen);
    clock.tick(5040, 30, seen);
    expect(clock.seconds).toBeCloseTo(0.19, 9);
  });

  it('stands still in pause and goes on from the moment shown', () => {
    const clock = new MapMotionClock();
    expect(clock.mode).toBe('pause');
    expect(played(clock, 60)).toBe(0);
    expect(clock.seconds).toBe(0);
    clock.setMode('play');
    played(clock, 60);
    const shown = clock.seconds;
    expect(shown).toBeGreaterThan(0.9);
    clock.setMode('pause');
    expect(played(clock, 600, 30, 2000)).toBe(0);
    expect(clock.seconds).toBe(shown);
    clock.setMode('play');
    expect(clock.tick(60_000, 30, seen)).toBe(true);
    expect(clock.seconds).toBe(shown);
    clock.tick(60_040, 30, seen);
    expect(clock.seconds).toBeCloseTo(shown + 0.04, 9);
  });

  it('shows second 0 as a poster, and plays on from it', () => {
    const clock = new MapMotionClock();
    clock.setMode('play');
    played(clock, 120);
    expect(clock.seconds).toBeGreaterThan(1.9);
    expect(clock.setMode('poster')).toBe(true);
    expect(clock.seconds).toBe(0);
    expect(played(clock, 60, 30, 3000)).toBe(0);
    expect(clock.seconds).toBe(0);
    expect(clock.setMode('poster')).toBe(false);
    clock.setMode('play');
    played(clock, 31, 30, 5000);
    expect(clock.seconds).toBeCloseTo(0.5, 1);
  });

  it('holds the moment shown while out of sight, asking only when a frame would be due', () => {
    const clock = new MapMotionClock();
    clock.setMode('play');
    played(clock, 30);
    const shown = clock.seconds;
    let asked = 0;
    for (let frame = 0; frame < 120; frame++) {
      const due = clock.tick(1000 + (frame * 1000) / 60, 30, () => { asked++; return false; });
      expect(due).toBe(false);
    }
    expect(asked).toBeGreaterThan(0);
    expect(clock.seconds).toBe(shown);
    expect(clock.tick(3000, 30, seen)).toBe(true);
    expect(clock.seconds - shown).toBeLessThan(1 / 30);
    // Not asked while no frame is due.
    expect(clock.tick(3005, 30, () => { throw new Error('asked between frames'); })).toBe(false);
  });

  it('keeps time but shows no frame at a rate of none', () => {
    const clock = new MapMotionClock();
    clock.setMode('play');
    expect(clock.tick(0, 0, seen)).toBe(false);
    expect(clock.tick(100, 0, unseen)).toBe(false);
    expect(clock.seconds).toBe(0);
    expect(clock.tick(134, 30, seen)).toBe(true);
    expect(clock.seconds).toBeCloseTo(0.134, 9);
  });
});

describe('drifts and the shader\'s clock, wrapped', () => {
  const velocities = [0, -0.32, 0.085, 0.028, -0.06, 0.02, 0, 0];

  it('wraps the clock to its loop exactly', () => {
    expect(loopTime(MOTION_LOOP * 3 + 1.5)).toBe(1.5);
    expect(loopTime(MOTION_LOOP)).toBe(0);
    expect(loopTime(3 * 24 * 3600 + 0.25)).toBeLessThan(MOTION_LOOP);
  });

  it('gives exactly the velocity times the seconds, wrapped to the tile, while the velocities stay', () => {
    const track = new DriftTrack(4);
    for (const seconds of [0.5, 10, 64 / 0.32, 1e7]) {
      const drifts = track.at(velocities, seconds);
      velocities.forEach((velocity, index) => {
        const unwrapped = velocity * seconds;
        expect(drifts[index]).toBe(Math.fround(unwrapped - Math.floor(unwrapped / PATTERN_TILE) * PATTERN_TILE));
      });
    }
  });

  it('hands the shader drifts that stay small however long a map plays', () => {
    const drifts = new DriftTrack(4).at(velocities, 3 * 24 * 3600 + 0.25);
    for (const drift of drifts) {
      expect(drift).toBeGreaterThanOrEqual(0);
      expect(drift).toBeLessThan(PATTERN_TILE);
    }
  });

  it('moves across a wrap by the same small step as anywhere else', () => {
    const track = new DriftTrack(4);
    for (const seconds of [10, PATTERN_TILE / 0.32 - 0.01, MOTION_LOOP * 7 - 0.01, 1e7]) {
      const before = Array.from(track.at(velocities, seconds));
      const after = track.at(velocities, seconds + 1 / 30);
      before.forEach((value, index) => expect(Math.abs(stepAcross(value, after[index]!))).toBeLessThan(0.05));
    }
  });

  it('writes into the array it is given', () => {
    const into = new Float32Array(8);
    expect(new DriftTrack(4).at(velocities, 5, into)).toBe(into);
    expect(Array.from(into).some((value) => value !== 0)).toBe(true);
  });

  it('goes on from where the drifts stood when the velocities change, without a jump', () => {
    const track = new DriftTrack(1);
    expect(Array.from(track.at([0.5, 0], 100))).toEqual([50, 0]);
    // A wind turning and picking up.
    const before = Array.from(track.at([0.5, 0], 120));
    const after = track.at([-1, 2], 120);
    expect(Array.from(after)).toEqual(before);
    const later = track.at([-1, 2], 121);
    expect(stepAcross(after[0]!, later[0]!)).toBeCloseTo(-1, 5);
    expect(stepAcross(after[1]!, later[1]!)).toBeCloseTo(2, 5);
  });

  it('shows no drift at second 0, and plays on from it after the clock went back', () => {
    const track = new DriftTrack(1);
    track.at([0.5, 0], 100);
    track.at([1, 1], 110);
    expect(Array.from(track.at([1, 1], 0))).toEqual([0, 0]);
    // A thumbnail took second 0; the moment shown comes back as it was.
    const shown = Array.from(track.at([1, 1], 111));
    expect(shown[0]).toBeCloseTo(56, 5);
    // Play resumed from a poster: from second 0 on.
    expect(Array.from(track.at([1, 1], 2))).toEqual([2, 2]);
  });
});
