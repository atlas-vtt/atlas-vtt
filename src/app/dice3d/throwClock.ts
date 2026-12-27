/** The dice's longest step: a longer one would jump over their impacts. */
const STEP_MS = 40;
/**
 * No frame for this long, and a timer moves the dice on. A window on another workspace, behind
 * others or on a busy machine gets few frames or none, while the whoosh plays on in real time:
 * dice that waited for a frame would bring their result seconds after it.
 */
const STALL_MS = 50;

/**
 * Runs a throw in real time, whatever frames the window gets. `advance` moves the dice on by so many
 * seconds and says whether anything is left to do; `paint` draws them, only ever in a frame. Calls
 * `ended` after the last frame. Returns the function that stops it.
 */
export function runThrow(win: Window, advance: (seconds: number) => boolean, paint: () => void, ended: () => void): () => void {
  let last = win.performance.now();
  let more = true;
  let timer: number | undefined;
  let frame = 0;

  const catchUp = (now: number): void => {
    for (let left = now - last; more && left > 0; left -= STEP_MS) more = advance(Math.min(STEP_MS, left) / 1000);
    // A frame carries the time it was asked for, which can lie before the timer's last step.
    last = Math.max(last, now);
    win.clearTimeout(timer);
    if (more) timer = win.setTimeout(() => catchUp(win.performance.now()), STALL_MS);
  };
  const tick = (now: number): void => {
    catchUp(now);
    paint();
    if (more) frame = win.requestAnimationFrame(tick);
    else ended();
  };
  catchUp(last);
  frame = win.requestAnimationFrame(tick);

  return () => {
    more = false;
    win.clearTimeout(timer);
    win.cancelAnimationFrame(frame);
  };
}
