import type { Rect } from '../panelGeometry';
import { CARD } from '../stashFan';
import { frameMotion, poseAt, turnedFlight, turnLeft, type FacePose, type Flight, type FlightEnd, type FrameMotion } from './flightPath';

/**
 * A flight as the browser plays it: keyframes sampled along the path, played at a steady rate, so the compositor runs
 * the whole way, curve and easing included, even while the page opening under it keeps the main thread busy. Only
 * `translate`, `rotate`, `scale` and `opacity` move.
 */

/** Samples per flight: about one per frame at 60 Hz. */
export const SAMPLES = 28;
/**
 * A face that comes out of a panel (minimizing) shows over its page in this share of the flight, where it lies, while
 * the panel fades out around it; only then it sets out, so no frame shows the page beside it.
 */
export const SHOW_SHARE = 0.16;

/** Where on its way the face of `flight` is at `t`, a share of the flight's time: one coming out of a panel waits there as it shows. */
export function wayShare(flight: Pick<Flight, 'panel'>, t: number): number {
  return flight.panel === 'from' ? Math.max(0, (t - SHOW_SHARE) / (1 - SHOW_SHARE)) : t;
}

/** The face's size as it is laid out: its panel end's, so the picture is never drawn larger than it was decoded for. */
export interface FaceSize {
  readonly width: number;
  readonly height: number;
}

/** What each part of a flight plays. */
export interface FlightFrames {
  /** The face's place, lean and size. */
  readonly face: Keyframe[];
  /** The face as a whole: it shows over the panel it comes out of. */
  readonly body: Keyframe[];
  /** The picture, scaled back so it is never squeezed while the face's box changes shape. */
  readonly picture: Keyframe[];
  /** The plain book's mark, scaled back the same way and drawn at the stash's size or smaller. */
  readonly mark: Keyframe[];
  /** The `to` end's look over the `from` end's. */
  readonly toLook: Keyframe[];
  readonly fromLook: Keyframe[];
  readonly shadow: Keyframe[];
  /** The panel's frame, travelling with the face; null where the frame keeps still. */
  readonly frame: Keyframe[] | null;
}

/**
 * Where the frame stands, its pages inside it, while it moves with the face; `by`, how far it stood off that as its
 * flight turned, which wears off as the face's does.
 */
export interface FrameAt {
  readonly box: Rect;
  readonly pages: Rect;
  readonly by?: FrameMotion;
}

/** How the frame moves at `t`, a share of `flight`'s time. */
export function frameMotionAt(frame: FrameAt, flight: Flight, t: number): FrameMotion {
  const motion = frameMotion(frame.box, frame.pages, poseAt(flight, t));
  if (!frame.by || !flight.turn) return motion;
  const left = turnLeft(flight.turn.at, t);
  return { x: motion.x + frame.by.x * left, y: motion.y + frame.by.y * left, rotate: motion.rotate + frame.by.rotate * left, scale: motion.scale + frame.by.scale * left };
}

const px = (value: number): string => `${value.toFixed(3)}px`;

/** The face's place at `pose`, for a face of `size` turning about its centre. */
export function faceTransform(pose: FacePose, size: FaceSize): Keyframe {
  const sx = pose.width / size.width;
  const sy = pose.height / size.height;
  return { translate: `${px(pose.x - size.width / 2)} ${px(pose.y - size.height / 2)}`, rotate: `${pose.rotate.toFixed(3)}deg`, scale: `${sx.toFixed(5)} ${sy.toFixed(5)}` };
}

/** The picture's counter-scale at `pose`: it covers the face's box at one scale, as the stash's cover does its card. */
function pictureScale(pose: FacePose, size: FaceSize): Keyframe {
  const sx = pose.width / size.width;
  const sy = pose.height / size.height;
  const cover = Math.max(sx, sy);
  return { scale: `${(cover / sx).toFixed(5)} ${(cover / sy).toFixed(5)}` };
}

/** The plain book's mark: the stash card's mark at its size, never larger as the face grows past a card. */
function markScale(pose: FacePose, size: FaceSize): Keyframe {
  const drawn = Math.min(1, pose.width / CARD.width);
  return { scale: `${(drawn / (pose.width / size.width)).toFixed(5)} ${(drawn / (pose.height / size.height)).toFixed(5)}` };
}

/** Every part's keyframes for `flight`, with a face of `size`, and the frame's where it travels with the face. */
export function flightFrames(flight: Flight, size: FaceSize, frame: FrameAt | null): FlightFrames {
  const times = Array.from({ length: SAMPLES + 1 }, (_, index) => index / SAMPLES);
  const poses = times.map((t) => poseAt(flight, wayShare(flight, t)));
  const showing = flight.panel === 'from';
  return {
    face: poses.map((pose) => faceTransform(pose, size)),
    body: times.map((t) => ({ opacity: showing ? Math.min(1, t / SHOW_SHARE) : 1 })),
    picture: poses.map((pose) => pictureScale(pose, size)),
    mark: poses.map((pose) => markScale(pose, size)),
    toLook: poses.map((pose) => ({ opacity: pose.blend })),
    fromLook: poses.map((pose) => ({ opacity: pose.blend < 1 ? 1 : 0 })),
    shadow: poses.map((pose) => ({ opacity: pose.lift })),
    frame: frame && times.map((t) => {
      const motion = frameMotionAt(frame, flight, wayShare(flight, t));
      const moved = { translate: `${px(motion.x)} ${px(motion.y)}`, rotate: `${motion.rotate.toFixed(3)}deg`, scale: `${motion.scale.toFixed(5)}` };
      return showing ? { ...moved, opacity: Math.max(0, 1 - t / SHOW_SHARE) } : moved;
    }),
  };
}

/**
 * `flight`, its frame moving from `frame` where it has one, turned at `t` toward `to` on pages standing in a frame laid
 * out in `box`: the face and the frame both go on from where they are.
 */
export function turnAt(flight: Flight, frame: FrameAt | null, t: number, box: Rect, to: FlightEnd): { flight: Flight; frame: FrameAt | null } {
  const turned = turnedFlight(flight, t, to);
  if (!frame) return { flight: turned, frame: null };
  const was = frameMotionAt(frame, flight, t);
  const now = frameMotionAt({ box, pages: to.rect }, turned, t);
  return { flight: turned, frame: { box, pages: to.rect, by: { x: was.x - now.x, y: was.y - now.y, rotate: was.rotate - now.rotate, scale: was.scale - now.scale } } };
}
