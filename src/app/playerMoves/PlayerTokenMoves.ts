import { MoveRate } from '../online/gm/moveCheck';
import { PlayerDrags } from '../online/gm/playerDrags';
import { isPrimaryPress } from '../pixi/utils/pointerButtons';
import { DEFAULT_TURN_OPTIONS } from '../initiative/turnOptions';
import type { PlayerOverlay } from '../services/PlayerSceneOverlay';
import type { SettingsService } from '../services/SettingsService';
import type { TvRotation } from '../services/tableTvSettings';
import { playerWindowStore } from '../stores/playerWindowStore';
import type { PlayerFrame } from '../types/playerFrame';
import { levelObjects } from '../levels/levelObjects';
import { mapTokens } from '../tokens/offMap';
import { setHeldOnWindow } from './heldOnWindow';
import { MoveNote } from './MoveNote';
import { moveRefusal, WINDOW_SCENE, type PlayerMoveScene } from './moveScene';
import { tokenUnder } from './tokenUnder';
import { fromPictureCentre, toWorld } from './windowPoint';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The player window as moving tokens on it reads it. */
export interface MoveWindow {
  /** The scene it shows, or null while that lets nobody move tokens. */
  scene(): PlayerMoveScene | null;
  /** The picture players see live now; null while they see none (the curtain, a held picture, the TV's set-up). */
  frame(): PlayerFrame | null;
  /** How the table TV turns the picture. */
  rotation(): TvRotation;
}

/** On the player window's body while tokens can be moved on it: its picture then takes presses instead of moving the window. */
const MOVES_CLASS = 'atlas-player-window--moves';
/** With it while the window is in full screen, which has no title bar to move it by. */
const FULL_SCREEN_CLASS = 'atlas-player-window--full-screen';
/** While the mouse is over a token it can take, and while it drags one. */
const OVER_CLASS = 'atlas-player-window--over-token';
const DRAG_CLASS = 'atlas-player-window--drags-token';
/** How far a press moves before it drags its token, in CSS pixels: a finger that only taps moves nothing. */
const DRAG_SLOP = { mouse: 3, touch: 8 };
/** How far beside a token a finger still takes it, in CSS pixels. */
const FINGER_SLACK = 14;

/** A pointer that took a token: which, where its middle lies from the pointer in world pixels, and whether it moves it yet. */
interface Finger {
  readonly mover: string;
  readonly tokenId: string;
  readonly grip: Point;
  readonly from: Point;
  moving: boolean;
}

/**
 * Moves the party's tokens on the player window, by touch and by mouse, while the GM allows it
 * (`playersMoveTokens`). Every pointer moves a token of its own, so a table moves several at once; two
 * fingers never zoom. The drags are online players' own (`PlayerDrags`): the same checks and walls, live
 * on the GM's map, one undo step, and the GM's own hand on a token wins. Only tokens the party may move
 * and players see are found; a press on anything else does nothing, so it tells nobody what lies there.
 */
export class PlayerTokenMoves implements PlayerOverlay {
  private layer: HTMLElement | null = null;
  private note: MoveNote | null = null;
  private readonly fingers = new Map<number, Finger>();
  /** The drags of the presented scene, and what ends following its store. */
  private bound: { readonly scene: PlayerMoveScene; readonly drags: PlayerDrags; readonly unfollow: () => void } | null = null;
  private readonly stopFollowing: ReadonlyArray<() => void>;

  constructor(private readonly settings: SettingsService, private readonly window: MoveWindow) {
    this.stopFollowing = [settings.onChange(() => this.applySwitch()), playerWindowStore.subscribe(() => this.applySwitch())];
  }

  mount(parent: HTMLElement): void {
    this.layer = parent;
    this.note = new MoveNote(parent);
    const surface = parent.parentElement ?? parent;
    surface.addEventListener('pointerdown', this.onDown);
    surface.addEventListener('pointermove', this.onMove);
    surface.addEventListener('pointerup', this.onUp);
    surface.addEventListener('pointercancel', this.onCancel);
    this.applySwitch();
  }

  present(): void {
    this.letGo();
    this.bound?.unfollow();
    this.bound = null;
    const scene = this.window.scene();
    if (!scene) return;
    const drags = new PlayerDrags(scene.store, {
      context: (state, mover) => scene.context(state, mover, this.movesOnTurn()),
      now: () => performance.now(),
      // A finger that rests keeps its token: its release always comes
      setTimer: () => 0,
      clearTimer: () => undefined,
      rate: new MoveRate(Number.POSITIVE_INFINITY),
    });
    this.bound = { scene, drags, unfollow: scene.store.subscribe(() => drags.storeChanged(scene.store.getState())) };
  }

  releaseSource(): void {
    this.hold();
    this.bound?.unfollow();
    this.bound = null;
  }

  /** The GM goes to another scene: every token is put down where it is. */
  hold(): void {
    this.letGo();
  }

  destroy(): void {
    this.releaseSource();
    this.stopFollowing.forEach((stop) => stop());
    this.note?.clear();
    const surface = this.layer?.parentElement;
    surface?.removeEventListener('pointerdown', this.onDown);
    surface?.removeEventListener('pointermove', this.onMove);
    surface?.removeEventListener('pointerup', this.onUp);
    surface?.removeEventListener('pointercancel', this.onCancel);
    this.layer?.doc.body.classList.remove(MOVES_CLASS, FULL_SCREEN_CLASS, OVER_CLASS, DRAG_CLASS);
    this.layer = null;
  }

  private allowed(): boolean {
    return this.settings.get('localPlayerView').playersMoveTokens === true;
  }

  private movesOnTurn(): boolean {
    return (this.settings.get('initiativeTurnOptions') ?? DEFAULT_TURN_OPTIONS).movesOnTurn;
  }

  private applySwitch(): void {
    const allowed = this.allowed();
    if (!allowed) this.letGo();
    const body = this.layer?.doc.body;
    body?.classList.toggle(MOVES_CLASS, allowed);
    body?.classList.toggle(FULL_SCREEN_CLASS, playerWindowStore.getState().fullScreen);
  }

  /** Where an event lies from the middle of the players' picture; null on something that stands over the map. */
  private pressAt(event: PointerEvent): Point | null {
    const layer = this.layer;
    const target = event.target;
    if (!layer || !(target === layer || target === layer.parentElement || (target as Element | null)?.id === 'atlas-player-canvas')) return null;
    return this.placeOf(event, layer);
  }

  private placeOf(event: PointerEvent, layer: HTMLElement): Point {
    const { innerWidth, innerHeight } = layer.win;
    return fromPictureCentre({ x: event.clientX, y: event.clientY }, { width: innerWidth, height: innerHeight }, this.window.rotation());
  }

  /** The token a press at `at` takes, and where its middle lies from it. */
  private find(at: Point, touch: boolean): { readonly tokenId: string; readonly grip: Point } | null {
    const frame = this.window.frame();
    const scene = this.bound?.scene;
    if (!frame || !scene || !this.allowed()) return null;
    const world = toWorld(at, frame);
    const tokens = mapTokens(levelObjects(scene.store.getState()));
    const tokenId = tokenUnder(world, tokens, scene.movable(), scene.cell(), touch ? FINGER_SLACK / frame.scale : 0);
    const token = tokenId === null ? undefined : tokens[tokenId];
    return tokenId === null || !token ? null : { tokenId, grip: { x: token.x - world.x, y: token.y - world.y } };
  }

  private readonly onDown = (event: PointerEvent): void => {
    const at = isPrimaryPress(event) ? this.pressAt(event) : null;
    const found = at && this.find(at, event.pointerType !== 'mouse');
    const scene = this.bound?.scene;
    if (!at || !found || !scene || [...this.fingers.values()].some(({ tokenId }) => tokenId === found.tokenId)) return;
    const mover = `${WINDOW_SCENE}:${event.pointerId}`;
    const refusal = moveRefusal(scene, mover, found.tokenId, this.movesOnTurn());
    if (refusal !== null) {
      if (refusal === 'turn' || refusal === 'paused') this.note?.show(refusal, at);
      return;
    }
    this.note?.clear();
    this.fingers.set(event.pointerId, { mover, ...found, from: at, moving: false });
    // The drag goes on over the lists and beyond the window's edge
    this.layer?.parentElement?.setPointerCapture(event.pointerId);
    this.markPointer(event);
  };

  private readonly onMove = (event: PointerEvent): void => {
    const finger = this.fingers.get(event.pointerId);
    const layer = this.layer;
    if (!finger || !layer) {
      this.markPointer(event);
      return;
    }
    const at = this.placeOf(event, layer);
    if (!finger.moving && Math.hypot(at.x - finger.from.x, at.y - finger.from.y) < DRAG_SLOP[event.pointerType === 'mouse' ? 'mouse' : 'touch']) return;
    const place = this.tokenPlace(finger, at);
    if (!place || !this.bound) return;
    finger.moving = true;
    setHeldOnWindow(this.bound.scene.store, finger.tokenId, true);
    this.bound.drags.receive(finger.mover, { t: 'drag', scene: WINDOW_SCENE, id: finger.tokenId, ...place });
  };

  private readonly onUp = (event: PointerEvent): void => {
    const finger = this.take(event.pointerId);
    const layer = this.layer;
    this.markPointer(event);
    if (!finger?.moving || !layer || !this.bound) return;
    const at = this.placeOf(event, layer);
    const place = this.tokenPlace(finger, at);
    if (!place) {
      this.bound.drags.playerLeft(finger.mover);
      return;
    }
    const dropped = this.bound.drags.drop(finger.mover, { t: 'move', scene: WINDOW_SCENE, id: finger.tokenId, ...place });
    if (dropped === 'turn' || dropped === 'paused') this.note?.show(dropped, at);
  };

  private readonly onCancel = (event: PointerEvent): void => {
    const finger = this.take(event.pointerId);
    if (finger?.moving) this.bound?.drags.cancel(finger.mover, { t: 'drag-cancel', scene: WINDOW_SCENE, id: finger.tokenId });
  };

  /** Where the finger at `at` has its token; null while players see no live picture. */
  private tokenPlace(finger: Finger, at: Point): Point | null {
    const frame = this.window.frame();
    if (!frame) return null;
    const { x, y } = toWorld(at, frame);
    return { x: x + finger.grip.x, y: y + finger.grip.y };
  }

  private take(pointerId: number): Finger | undefined {
    const finger = this.fingers.get(pointerId);
    this.fingers.delete(pointerId);
    if (finger && this.bound) setHeldOnWindow(this.bound.scene.store, finger.tokenId, false);
    return finger;
  }

  /** Every finger lets go: its token is put down where it is, as a drop puts it down. */
  private letGo(): void {
    for (const pointerId of [...this.fingers.keys()]) {
      const finger = this.take(pointerId);
      if (finger?.moving) this.bound?.drags.playerLeft(finger.mover);
    }
  }

  /** The mouse shows whether it can take the token it is over, and that it holds one. */
  private markPointer(event: PointerEvent): void {
    const body = this.layer?.doc.body;
    if (!body || event.pointerType !== 'mouse') return;
    const drags = this.fingers.has(event.pointerId);
    const at = drags ? null : this.pressAt(event);
    body.classList.toggle(DRAG_CLASS, drags);
    body.classList.toggle(OVER_CLASS, at !== null && this.find(at, false) !== null);
  }
}
