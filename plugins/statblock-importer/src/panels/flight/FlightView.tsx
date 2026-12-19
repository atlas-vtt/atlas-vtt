import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { BookOpen } from 'lucide-react';
import type { Rect } from '../panelGeometry';
import { CARD } from '../stashFan';
import { faceTransform, type FaceSize, type FlightFrames } from './flightFrames';
import type { EndLook, FlightFace } from './flightPath';

/** The stash card's frame (`_stash.scss`, `$stash-cover-edge` and its light side), at a card's own size. */
const CARD_FRAME = [[0, 0, 0, 1, 'rgba(0, 0, 0, 0.42)'], [0, 1, 2, 0, 'rgba(0, 0, 0, 0.32)'], [0, 6, 18, 0, 'rgba(0, 0, 0, 0.34)']] as const;
const CARD_LIGHT = 'rgba(255, 255, 255, 0.24)';

/** A look's corners and, for the stash's end, its frame, in the face's own pixels, so they are exact where the face lies at `end`. */
function lookStyle(look: EndLook, end: Rect, size: FaceSize): React.CSSProperties {
  const sx = size.width / end.width;
  const sy = size.height / end.height;
  const style: React.CSSProperties = { borderRadius: `${look.corner * sx}px / ${look.corner * sy}px` };
  if (!look.framed) return style;
  // A stash card's frame is drawn at the card's size and scaled with it; the face is drawn at its own size.
  const k = Math.sqrt((size.width / CARD.width) * (size.height / CARD.height));
  const shadow = CARD_FRAME.map(([x, y, blur, spread, colour]) => `${x * k}px ${y * k}px ${blur * k}px ${spread * k}px ${colour}`);
  return { ...style, boxShadow: [...shadow, `inset 0 0 0 ${k}px ${CARD_LIGHT}`].join(', ') };
}

interface LooksProps {
  readonly face: FlightFace;
  readonly from: React.CSSProperties;
  readonly to: React.CSSProperties;
  /** Draws the cover's decoded picture into a look's canvas. */
  readonly draw: (canvas: HTMLCanvasElement | null) => void;
}

function Looks({ face, from, to, draw }: LooksProps): React.JSX.Element {
  const inside = face.kind === 'cover'
    ? <canvas className="asi-flight__picture" ref={draw} />
    : <span className="asi-flight__mark"><BookOpen aria-hidden="true" /></span>;
  return (
    <div className="asi-flight__body">
      <div className="asi-flight__shadow" />
      <div className="asi-flight__paper" />
      <div className="asi-flight__look" data-end="from" style={from}>{inside}</div>
      <div className="asi-flight__look" data-end="to" style={to}>{inside}</div>
    </div>
  );
}

const PLAIN: KeyframeAnimationOptions = { easing: 'linear', fill: 'forwards' };
/** A face settling onto a place, quickly and softly. */
const SETTLE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/**
 * A flying book's face over everything in its window, Atlas's asset manager too: its cover, or a plain book's face.
 * It is laid out once at its panel end's size and only ever moved by the compositor; it takes no presses.
 */
export class FlightView {
  readonly element: HTMLElement;
  private readonly root: Root;
  private readonly playing: Animation[] = [];

  /**
   * `picture` is the cover decoded (`CoverPictures`), drawn into the face as it is made: an image element made for the
   * face would load it again, and its first frames would show the face's empty ground where the page just was.
   */
  constructor(doc: Document, private readonly face: FlightFace, readonly size: FaceSize, private readonly picture: HTMLImageElement | null) {
    this.element = doc.body.createDiv({ cls: 'asi-importer asi-flight' });
    this.element.setAttribute('aria-hidden', 'true');
    Object.assign(this.element.style, { width: `${size.width}px`, height: `${size.height}px` });
    this.root = createRoot(this.element);
  }

  /** Draws the looks of the two ends: `from` where the face lies at `fromRect`, `to` at `toRect`. */
  dress(from: EndLook, fromRect: Rect, to: EndLook, toRect: Rect): void {
    flushSync(() => this.root.render(<Looks face={this.face} from={lookStyle(from, fromRect, this.size)} to={lookStyle(to, toRect, this.size)} draw={this.draw} />));
  }

  /** The cover at the resolution the face is ever drawn at, its shape kept: the canvas covers the face as an image does. */
  private readonly draw = (canvas: HTMLCanvasElement | null): void => {
    const picture = this.picture;
    if (!canvas || !picture || picture.naturalWidth <= 0 || picture.naturalHeight <= 0) return;
    const dpr = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
    const scale = Math.min(1, Math.max((this.size.width * dpr) / picture.naturalWidth, (this.size.height * dpr) / picture.naturalHeight));
    canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
    const pen = canvas.getContext('2d');
    if (!pen) return;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  };

  /** Plays `frames` over `duration` ms in place of what it played, from now or on the time of `along`. */
  play(frames: FlightFrames, duration: number, along: Animation | null = null): Animation {
    // Read before what it played stops, which forgets its time.
    const time: AnimationTime | null = along && { startTime: along.startTime, currentTime: along.currentTime };
    this.stop();
    const options = { ...PLAIN, duration };
    const part = (selector: string): HTMLElement[] => [...this.element.querySelectorAll<HTMLElement>(selector)];
    const moving = this.element.animate(frames.face, options);
    this.playing.push(moving);
    for (const body of part('.asi-flight__body')) this.playing.push(body.animate(frames.body, options));
    for (const picture of part('.asi-flight__picture, .asi-flight__mark')) this.playing.push(picture.animate(picture.matches('.asi-flight__picture') ? frames.picture : frames.mark, options));
    for (const look of part('.asi-flight__look')) this.playing.push(look.animate(look.dataset.end === 'to' ? frames.toLook : frames.fromLook, options));
    for (const shadow of part('.asi-flight__shadow')) this.playing.push(shadow.animate(frames.shadow, options));
    if (time) for (const animation of this.playing) keepTime(animation, time);
    return moving;
  }

  /**
   * Moves the face from where it is drawn now onto `to` over `duration` ms, over the motion it has: a face still on its
   * way lands as that motion ends (`aimAt`).
   */
  slide(to: Rect, duration: number): Animation {
    const moving = this.element.animate([this.drawn(), this.onto(to)], { duration, easing: SETTLE, fill: 'forwards' });
    this.playing.push(moving);
    return moving;
  }

  /**
   * Moves the face from where it is drawn now onto `to` and fades it out, over `duration` ms: it gives way to what lies
   * under it; through plain `paper` first, where that is given.
   */
  giveWay(to: Rect, duration: number, paper: string | null = null): Animation {
    const options: KeyframeAnimationOptions = { duration, easing: SETTLE, fill: 'forwards' };
    const moving = this.element.animate([this.settled(), this.onto(to)], options);
    const fading = this.element.animate(paper ? [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0 }], options);
    this.playing.push(moving, fading);
    if (!paper) return fading;
    for (const sheet of this.element.querySelectorAll<HTMLElement>('.asi-flight__paper')) sheet.style.backgroundColor = paper;
    for (const look of this.element.querySelectorAll<HTMLElement>('.asi-flight__look')) this.playing.push(look.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], options));
    return fading;
  }

  /** Where the face is drawn now, whatever moves it. */
  private drawn(): Keyframe {
    const style = this.element.ownerDocument.defaultView?.getComputedStyle(this.element);
    return { translate: style?.translate ?? 'none', rotate: style?.rotate ?? 'none', scale: style?.scale ?? 'none' };
  }

  /**
   * Where the face is drawn now, and what moved it there gone: a second motion of the face over the first would leave
   * neither to the compositor, and the face would move only as often as the page draws a frame.
   */
  private settled(): Keyframe {
    const drawn = this.drawn();
    for (const animation of this.playing) if (animation.effect && 'target' in animation.effect && animation.effect.target === this.element) animation.cancel();
    return drawn;
  }

  /** The face lying flat on `to`. */
  private onto(to: Rect): Keyframe {
    return faceTransform({ ...centre(to), width: to.width, height: to.height, rotate: 0, lift: 0, blend: 1 }, this.size);
  }

  /** Holds the face where it is now. */
  freeze(): void {
    for (const animation of this.playing) animation.pause();
  }

  /** Fades the face out over `duration` ms: its panel closed under it. */
  fadeOut(duration: number): Animation {
    const fading = this.element.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing: 'ease-out', fill: 'forwards' });
    this.playing.push(fading);
    return fading;
  }

  private stop(): void {
    for (const animation of this.playing.splice(0)) animation.cancel();
  }

  remove(): void {
    this.stop();
    this.root.unmount();
    this.element.remove();
  }
}

/**
 * `animation` set on the time of `along`, which it replaces: on its start time where it has one, so it plays from the
 * frame it is made in, not holding still until the page can start it.
 */
export function keepTime(animation: Animation, along: AnimationTime): void {
  if (along.startTime !== null) animation.startTime = along.startTime;
  else animation.currentTime = along.currentTime;
}

/** Where an animation is in time. */
type AnimationTime = Pick<Animation, 'startTime' | 'currentTime'>;

const centre = (rect: Rect): { x: number; y: number } => ({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
