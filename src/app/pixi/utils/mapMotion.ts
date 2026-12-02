/**
 * How what moves by itself on a map (liquids, the effects of measured areas) keeps time, without
 * the numbers ever growing: every pattern a shader draws repeats every `PATTERN_TILE` cells, every
 * pulse completes whole cycles in `MOTION_LOOP` seconds, and the drifts are worked out here in
 * double precision and handed over wrapped. So a map left playing for days moves as smoothly as in
 * its first minute, and a wrap shows no seam.
 */

import type { MapVideoMode } from '../mosaicCanvas/video/mapVideoPlayback';
import { animationFrameDue, slotsOf } from './animationFrames';

/** Seconds after which a shader's clock starts again; every pulse of a pattern completes whole cycles in it. */
export const MOTION_LOOP = 4096;
/** Cells after which every pattern repeats, so a drift may wrap by it unseen. */
export const PATTERN_TILE = 64;
/** At most this many frames a second while something moves: it moves slowly and every frame is a render. */
export const MOTION_FPS = 30;
/** The longest step the clock takes between two frames: a stalled window resumes where it was. */
const MAX_STEP_MS = 100;

/** What moves and stands still with the map's animated parts (`MapVideoMode`). */
export interface MapPlayer {
  setMode(mode: MapVideoMode): void;
}

const wrap = (value: number, period: number): number => value - Math.floor(value / period) * period;

/** A shader's clock at `seconds` of motion. */
export function loopTime(seconds: number): number {
  return wrap(seconds, MOTION_LOOP);
}

/** Drift velocities, cells a second, as pairs in a layer's own frame: one pair for each drift its shader reads. */
export type DriftVelocities = readonly number[];

/**
 * Where a set of drifts has come to, each pair wrapped to `PATTERN_TILE`. Velocities may change
 * at any moment (a wind turning or picking up): the track goes on from where the drifts stood then,
 * so a change never makes a pattern jump. Kept the same, they give exactly `velocity × seconds`.
 */
export class DriftTrack {
  /** Where the drifts stood at second `since`, from which they move at `velocity`. */
  private readonly base: Float64Array;
  private readonly velocity: Float64Array;
  private since = 0;
  private moving = false;

  constructor(pairs: number) {
    this.base = new Float64Array(pairs * 2);
    this.velocity = new Float64Array(pairs * 2);
  }

  /**
   * The drifts at `seconds` of motion moving at `velocities`, written into `into`. Second 0 is the
   * still picture: no drift, whatever came before. A clock gone back past the last change (play
   * resumed from a poster) starts the track again from second 0.
   */
  at(velocities: DriftVelocities, seconds: number, into: Float32Array = new Float32Array(this.base.length)): Float32Array {
    if (seconds === 0) return into.fill(0);
    if (seconds < this.since) {
      this.base.fill(0);
      this.since = 0;
    }
    if (!this.moving || this.velocity.some((value, index) => value !== (velocities[index] ?? 0))) {
      for (let index = 0; index < this.base.length; index++) {
        if (this.moving) this.base[index] = this.drift(index, seconds);
        this.velocity[index] = velocities[index] ?? 0;
      }
      if (this.moving) this.since = seconds;
      this.moving = true;
    }
    for (let index = 0; index < this.base.length; index++) into[index] = this.drift(index, seconds);
    return into;
  }

  private drift(index: number, seconds: number): number {
    return wrap(this.base[index]! + this.velocity[index]! * (seconds - this.since), PATTERN_TILE);
  }
}

/**
 * The clock a layer of moving map art plays by, on the map video's rules: in `play` its seconds
 * advance (a step capped at `MAX_STEP_MS`) and a frame is due at most `fps` times a second on the
 * map's one animation clock (`animationFrameDue`), so the layer's frame shares its render with a
 * flickering light's; out of sight the moment holds. `pause` holds the moment shown, `poster`
 * (maps not animated, reduced motion) shows second 0, the still picture every picture of the scene
 * shows. The layer calls `tick` once a display frame while it plays; when it answers true, it
 * shows `seconds` and asks for one render.
 */
export class MapMotionClock {
  private current: MapVideoMode = 'pause';
  /** Seconds of motion counted, ahead of the moment shown by at most a frame. */
  private elapsed = 0;
  private shown = 0;
  private lastTick: number | null = null;
  private lastFrame: number | null = null;

  get mode(): MapVideoMode {
    return this.current;
  }

  /** The moment on screen, seconds of motion: what every piece of the layer shows. */
  get seconds(): number {
    return this.shown;
  }

  /** Plays by `mode` from now on; false when it already did. */
  setMode(mode: MapVideoMode): boolean {
    if (mode === this.current) return false;
    this.current = mode;
    if (mode === 'poster') this.shown = 0;
    this.hold();
    return true;
  }

  /**
   * Moves the clock on to `now` (the display frame's time in ms, `frameTime(ticker)`) and says
   * whether a frame is due at `fps` frames a second (the quality's 30 / 15 / 10; 0 holds the
   * picture) for a layer `seen` says is in sight, asked only when a frame would be due.
   */
  tick(now: number, fps: number, seen: () => boolean): boolean {
    if (this.current !== 'play') return false;
    if (this.lastTick !== null) this.elapsed += Math.min(Math.max(now - this.lastTick, 0), MAX_STEP_MS) / 1000;
    this.lastTick = now;
    if (!(fps > 0) || !animationFrameDue(now, this.lastFrame, slotsOf(1000 / fps))) return false;
    if (!seen()) {
      this.elapsed = this.shown;
      return false;
    }
    this.lastFrame = now;
    this.shown = this.elapsed;
    return true;
  }

  /** Holds the moment shown: time that passes until the next tick is not counted, and that tick's frame is due. */
  hold(): void {
    this.elapsed = this.shown;
    this.lastTick = null;
    this.lastFrame = null;
  }
}
