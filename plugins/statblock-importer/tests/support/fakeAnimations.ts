/**
 * The Web Animations call jsdom lacks (`Element.animate`), standing in for the browser's: each animation keeps what it
 * was asked to play, and runs to its end only when a test finishes it.
 */
export interface PlayedAnimation {
  readonly target: Element;
  readonly keyframes: Keyframe[];
  readonly duration: number;
  playState: AnimationPlayState;
  currentTime: number;
  readonly finished: Promise<PlayedAnimation>;
  finish(): void;
  cancel(): void;
  pause(): void;
}

export interface Played {
  readonly all: PlayedAnimation[];
  /** The animations still playing on elements matching `selector`. */
  running(selector: string): PlayedAnimation[];
  /** Ends every animation playing on elements matching `selector`. */
  finish(selector: string): Promise<void>;
  /** Takes the stand-in away. */
  restore(): void;
}

export function fakeAnimations(): Played {
  const all: PlayedAnimation[] = [];
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions = {}): PlayedAnimation {
      let settle: (value: PlayedAnimation) => void = () => undefined;
      let fail: (reason: unknown) => void = () => undefined;
      const finished = new Promise<PlayedAnimation>((resolve, reject) => {
        settle = resolve;
        fail = reject;
      });
      finished.catch(() => undefined);
      const duration = Number(options.duration ?? 0);
      const animation: PlayedAnimation = {
        target: this, keyframes, duration, playState: 'running', currentTime: 0, finished,
        finish: () => {
          if (animation.playState !== 'running') return;
          animation.playState = 'finished';
          animation.currentTime = duration;
          settle(animation);
        },
        cancel: () => {
          if (animation.playState !== 'running' && animation.playState !== 'paused') return;
          animation.playState = 'idle';
          fail(new DOMException('cancelled', 'AbortError'));
        },
        pause: () => {
          if (animation.playState === 'running') animation.playState = 'paused';
        },
      };
      all.push(animation);
      return animation;
    },
  });
  const running = (selector: string): PlayedAnimation[] => all.filter((each) => each.playState === 'running' && each.target.matches(selector));
  return {
    all,
    running,
    finish: async (selector) => {
      for (const each of running(selector)) each.finish();
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    restore: () => { Reflect.deleteProperty(Element.prototype, 'animate'); },
  };
}
