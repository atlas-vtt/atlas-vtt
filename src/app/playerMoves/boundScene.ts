import { MoveRate } from '../online/gm/moveCheck';
import { PlayerDrags } from '../online/gm/playerDrags';
import { setWindowDrags } from './heldOnWindow';
import type { MoveRules, PlayerMoveScene } from './moveScene';

/** The scene the player window shows, bound to the drags of its fingers. */
export interface BoundScene {
  readonly scene: PlayerMoveScene;
  readonly drags: PlayerDrags;
  /** Has the speeds of a limit on movement read before a finger takes a token: a drag never waits for a statblock. */
  prepare(): void;
  /** Stops following the scene's store. */
  unbind(): void;
}

/** Makes the drags of `scene`, which follow its store until `unbind`; `allowed` says whether tokens may be moved on the window at all. */
export function bindScene(scene: PlayerMoveScene, rules: () => MoveRules, allowed: () => boolean): BoundScene {
  const { store } = scene;
  const drags = new PlayerDrags(store, {
    context: (state, mover) => scene.context(state, mover, rules()),
    now: () => performance.now(),
    // A finger that rests keeps its token: its end always comes, as a release, a cancel or a lost pointer
    setTimer: () => 0,
    clearTimer: () => undefined,
    rate: new MoveRate(Number.POSITIVE_INFINITY),
  });
  const prepare = (): void => {
    if (allowed() && rules().limitMoves) scene.prepare();
  };
  let { tokens } = store.getState().objects;
  const unfollow = store.subscribe(() => {
    const state = store.getState();
    drags.storeChanged(state);
    if (state.objects.tokens === tokens) return;
    tokens = state.objects.tokens;
    prepare();
  });
  setWindowDrags(store, drags);
  prepare();
  return {
    scene, drags, prepare,
    unbind: () => {
      unfollow();
      setWindowDrags(store, null);
    },
  };
}
