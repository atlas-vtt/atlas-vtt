import React, { useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import { dieGeometry, faceIndexForValue, lyingHeight, REST_YAW, restingQuaternion } from '../../../dice3d/dieGeometry';
import { LANDED_AT, makeDie, restImmediately, stepDie } from '../../../dice3d/dieMotion';
import { beginThrow, burstOf } from '../../../dice3d/throwChain';
import type { Rng } from '../../../dice3d/dieTour';
import { GLEAM, landingLight } from '../../../dice3d/throwLight';
import { throwRandom } from '../../../dice3d/throwSeed';
import { layoutDice, type DiceScene, type RestingFrame } from '../../../dice3d/diceScene';
import { loadDiceArtwork } from '../../../dice3d/dieArtwork';
import { stagePixelRatio, type DiceRenderer, type StageDie } from '../../../dice3d/DiceRenderer';
import { borrowStage, returnStage } from '../../../dice3d/stagePool';
import { getDomHost } from '../../../host/dom';
import { bank, bounce, burst, rattle, reveal, rollEnd, rollStart, trackRoll } from '../../../dice3d/audio/diceSounds';
import type { DiceCrit } from '../../../tools/diceCrit';
import type { ThrowStyle } from '../../../dice3d/diceDisplay';

export interface DiceStageHandle {
  /**
   * Cuts the throw short: every die goes straight to its resting pose. Returns
   * whether anything was still flying; a click on a settled roll means something else.
   */
  skip: () => boolean;
}

interface DiceStageProps {
  scene: DiceScene;
  /** Known before landing: the burst has to fire the moment the dice touch down. */
  crit: DiceCrit;
  onSettled: () => void;
  /** Throws without a sound, e.g. in the player window while the DM's window plays it. */
  muted: boolean;
  /**
   * How the throw plays out. A faster one runs the dice's clock faster, so
   * paths and sounds stay the same in less time; the afterglow keeps real time,
   * or the sparks would freeze mid-shower.
   */
  style: ThrowStyle;
  /** Set in a shrunk roll: the dice lie still, and the view frames them instead of the whole stage. */
  frame: RestingFrame | null;
  /**
   * Seeds the throw: every window showing the same roll (the DM's map, the
   * player window) throws the same dice the same way. The roll's id.
   */
  seed: string;
  /** For screen readers; the canvas itself has no text. */
  label: string;
  className?: string;
  ref?: React.Ref<DiceStageHandle>;
}

/** Dropped dice start to fade this long after the roll lies, and are faded this much later. */
const DIM_AFTER = 0.18;
const DIM_FOR = 0.36;

/**
 * The longest the loop runs on after the dice came to rest: longer than the
 * longest spark of the high-crit burst. It stops as soon as the light has
 * swelled and the stage is still (`DiceRenderer.isStill`): an ordinary
 * landing's sparks are out after half of this. Without a renderer nobody can
 * tell, and it runs the whole time.
 */
const AFTERGLOW = 1.45;

/**
 * The stage: a canvas and a clock. The clock lives here, the maths in
 * `dice3d/`, which is why the throw can be tested without drawing a frame.
 * Without WebGL the canvas stays empty and the maths still runs. The loop stops
 * once every die rests and the stage is still, at the latest when the afterglow
 * ran out.
 */
export function DiceStage({ scene, crit, onSettled, muted, style, frame, seed, label, className, ref }: DiceStageProps): React.ReactElement {
  const { speed, maxWallHits } = style;
  const holderRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<DiceRenderer | null>(null);
  const diceRef = useRef<StageDie[]>([]);
  /** Each die's own randomness while it flies (its jolts), drawn from the seed like the rest of the throw. */
  const stepRandoms = useRef<Rng[]>([]);
  const frameRef = useRef<number | null>(null);
  const lastRef = useRef(0);
  const settledRef = useRef(false);
  // A stage may only stop its own flight. Zero belongs to no throw.
  const flightRef = useRef(0);
  const pendingLandings = useRef(0);
  const reduced = useReducedMotion() === true;

  const settledCb = useRef(onSettled);
  useEffect(() => {
    settledCb.current = onSettled;
  });

  const { offsets, radius } = useMemo(() => layoutDice(scene.plan.length), [scene]);
  const drops = useMemo(() => scene.plan.some((die) => die.dropped), [scene]);

  // The canvas belongs to the pool, not to this panel: a canvas whose context
  // was lost never gives a live one again, so contexts are lent and returned.
  // Declared first because effects run in declaration order.
  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const lease = borrowStage(holder.ownerDocument);
    holder.appendChild(lease.canvas);
    rendererRef.current = lease.renderer;
    return (): void => {
      rendererRef.current = null;
      returnStage(lease);
    };
  }, []);

  useEffect(() => {
    const stage = rendererRef.current?.stage();
    diceRef.current = scene.plan.map((die, i) => ({
      anim: makeDie(throwRandom(seed, -1 - i), offsets[i], radius, stage, lyingHeight(dieGeometry(die.sides))),
      sides: die.sides,
      waits: die.follows !== undefined,
      burst: burstOf(scene.plan, i),
    }));
    stepRandoms.current = scene.plan.map((_, i) => throwRandom(seed, 1000 + i));
    rendererRef.current?.setPlan(scene.plan);
  }, [scene, offsets, radius, seed]);

  const paint = useCallback((): void => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const resting = diceRef.current.filter((die) => die.anim.phase === 'rest');
    const lying = resting.length === diceRef.current.length && resting.length > 0;
    const rested = lying ? Math.min(...resting.map((die) => die.anim.restFor)) : 0;
    const emphasis = reduced ? 1 : landingLight(diceRef.current, speed);
    // Reduced motion lays the dice down at once: what they show, faded included, is there at once.
    const dim = !lying ? 0 : reduced ? 1 : Math.max(0, Math.min(1, (rested / speed - DIM_AFTER) / DIM_FOR));
    renderer.render(diceRef.current, emphasis, crit, dim);
  }, [crit, speed, reduced]);

  /** One frame on. Returns whether anything is left to do. */
  const advance = useCallback((dt: number): boolean => {
    for (const [i, die] of diceRef.current.entries()) {
      const wasResting = die.anim.phase === 'rest';
      const wasWaiting = die.anim.delay > 0;
      stepDie(die.anim, dt * speed, stepRandoms.current[i] ?? Math.random);
      if (die.waits && wasWaiting && die.anim.delay <= 0 && !wasResting && !muted) {
        flightRef.current = rollStart(die.anim.tour.duration * LANDED_AT / speed);
      }
      const hit = die.anim.impact;
      if (hit?.kind === 'settle') pendingLandings.current--;
      if (hit && !wasResting && !muted) {
        const pan = Math.max(-1, Math.min(1, hit.at[0] / die.anim.stage[0]));
        if (hit.kind === 'wall') bank(hit.strength, pan);
        else if (hit.kind === 'floor') bounce(hit.strength, pan);
        else if (hit.kind === 'settle') {
          // Only the last impact owns the result, even on a shared frame.
          if (pendingLandings.current === 0) {
            rollEnd(flightRef.current);
            reveal(crit);
          } else rattle(pan);
          if (die.burst) burst(die.burst === 'low');
        }
      }
    }

    if (!muted) trackRoll(flightRef.current, diceRef.current, speed, dt);
    const allResting = diceRef.current.every((die) => die.anim.phase === 'rest');
    if ((pendingLandings.current === 0 || allResting) && !settledRef.current) {
      settledRef.current = true;
      settledCb.current();
    }
    if (!allResting) return true;
    const rested = Math.min(...diceRef.current.map((die) => die.anim.restFor));
    if (rested < GLEAM * speed) return true;
    if (drops && rested < (DIM_AFTER + DIM_FOR) * speed) return true;
    return rested < AFTERGLOW * speed && rendererRef.current?.isStill() !== true;
  }, [muted, speed, drops, crit]);

  const start = useCallback((): void => {
    const holder = holderRef.current;
    const win = holder ? getDomHost().ownerWindow(holder) : undefined;
    if (!win || frameRef.current !== null) return;
    lastRef.current = win.performance.now();
    const tick = (now: number): void => {
      const previous = lastRef.current;
      // A missed frame must not permanently move the reveal behind the
      // sweep. Limit catch-up after a suspended window to avoid a burst.
      const elapsed = Math.max(0, now - previous);
      const step = Math.min(40, elapsed);
      lastRef.current = now - Math.min(80, elapsed - step);
      const more = advance(step / 1000);
      paint();
      frameRef.current = more ? win.requestAnimationFrame(tick) : null;
    };
    frameRef.current = win.requestAnimationFrame(tick);
  }, [advance, paint]);

  useImperativeHandle(ref, () => ({
    skip: (): boolean => {
      let flying = false;
      for (const die of diceRef.current) {
        if (die.anim.phase === 'rest') continue;
        restImmediately(die.anim, die.anim.target);
        flying = true;
      }
      if (flying) {
        paint();
        if (!muted) rollEnd(flightRef.current);
      }
      return flying;
    },
  }), [paint, muted]);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder) return;
    const win = getDomHost().ownerWindow(holder);

    const measure = (): void => {
      // The holder's size: the canvas is at least as large and is clipped to
      // it (`DiceRenderer.setView`). Layout size, not the bounding box: the
      // panel enters with a scale transform, and a size measured then would
      // stay squashed.
      const width = Math.max(1, Math.round(holder.clientWidth || 240));
      const height = Math.max(1, Math.round(holder.clientHeight || 190));
      rendererRef.current?.setView(width, height, stagePixelRatio(win), 0.5, frame?.halfWidth);
      // The walls move with the holder. Resting dice take the new size; a die
      // in flight keeps the stage it was thrown on, or its path would jump.
      const stage = rendererRef.current?.stage();
      if (stage) {
        for (const die of diceRef.current) {
          if (die.anim.phase === 'rest') die.anim.stage = stage;
        }
      }
      paint();
    };

    measure();
    win.addEventListener('resize', measure);
    // The popout's own observer: an observer from another window never fires there.
    const Observer = (win as typeof window).ResizeObserver as typeof ResizeObserver | undefined;
    const observer = Observer ? new Observer(measure) : null;
    observer?.observe(holder);
    return (): void => {
      win.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [paint, frame]);

  // The numerals and card stock are images; until they load the die is blank
  // card. The faces repaint themselves when their artwork arrives
  // (`dieAssets`); a stage at rest shows them with one more frame.
  useEffect(() => {
    let alive = true;
    void loadDiceArtwork().then(() => {
      if (alive && frameRef.current === null) paint();
    });
    return (): void => {
      alive = false;
    };
  }, [paint]);

  useEffect(() => {
    const targets = diceRef.current.map((die, i) => {
      const geometry = dieGeometry(die.sides);
      // Each die lies turned a little differently, as thrown dice do; from the seed, like the rest of the throw.
      const yaw = (throwRandom(seed, 2000 + i)() * 2 - 1) * REST_YAW;
      return restingQuaternion(geometry, faceIndexForValue(geometry, scene.faces[i] ?? 1), yaw);
    });
    const anims = diceRef.current.map((die) => die.anim);
    if (reduced) anims.forEach((anim, i) => restImmediately(anim, targets[i]!));
    else beginThrow(anims, scene.plan, targets, (i) => throwRandom(seed, i), maxWallHits, speed);
    settledRef.current = false;
    pendingLandings.current = anims.length;

    if (reduced) {
      paint();
      settledRef.current = true;
      if (!muted) reveal(crit);
      settledCb.current();
      return;
    }
    // The spin ends with the last die of the initial throw.
    // A die thrown later for an explosion starts the flight again (`advance`).
    const together = diceRef.current.filter((die) => !die.waits);
    if (!muted) flightRef.current = rollStart(Math.max(...together.map((die) => die.anim.delay + die.anim.tour.duration * LANDED_AT)) / speed);
    start();
  }, [scene, reduced, muted, speed, maxWallHits, seed, start, paint, crit]);

  useEffect(() => (): void => {
    const holder = holderRef.current;
    const win = holder ? getDomHost().ownerWindow(holder) : undefined;
    if (frameRef.current !== null) win?.cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    if (!muted) rollEnd(flightRef.current);
  }, [muted]);

  return <div ref={holderRef} role="img" aria-label={label} className={className} />;
}
