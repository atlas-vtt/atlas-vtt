import type { App } from 'obsidian';
import { remoteMapView } from '../soundRemote/remoteMapView';
import { PlayerWindowService } from '../services/PlayerWindowService';
import { showCamera } from '../pixi/viewCamera';
import type { Camera, MoveOptions, Point, Remove, ViewRect } from './apiTypes';

/**
 * The scene tab a companion acts on: the one the GM has in front, which
 * is the same tab the token half reads and moves. A companion follows
 * the GM rather than naming a tab, so switching tabs switches what it
 * drives without it being told.
 */
function activeTab(app: App): string | null {
  return remoteMapView(app.workspace)?.tabMetaStore.getState().activeTabId ?? null;
}

/** A number a place or a zoom can be. */
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A place on the map a companion asked for; null for anything that is not one. */
function pointOf(value: unknown): Point | null {
  if (typeof value !== 'object' || value === null) return null;
  const x: unknown = Reflect.get(value, 'x');
  const y: unknown = Reflect.get(value, 'y');
  if (!isNumber(x) || !isNumber(y)) return null;
  return { x, y };
}

/** A camera a companion asked for; null unless it has a place and a usable zoom. */
function cameraOf(value: unknown): Camera | null {
  if (typeof value !== 'object' || value === null) return null;
  const centerX: unknown = Reflect.get(value, 'centerX');
  const centerY: unknown = Reflect.get(value, 'centerY');
  const scale: unknown = Reflect.get(value, 'scale');
  if (!isNumber(centerX) || !isNumber(centerY) || !isNumber(scale) || scale <= 0) return null;
  return { centerX, centerY, scale };
}

/**
 * Subscribes to the camera players see.
 *
 * The service comes into being with the first player window and is kept
 * afterwards, so a companion that subscribes before one has ever been
 * opened would otherwise hear nothing for the rest of the session. The
 * workspace is watched and the subscription remade when the service
 * appears, which is the same shape as `tokenAccess`' map watch and for
 * the same reason: either side can change under a companion.
 */
const watches = new Set<Remove>();

function watchFrame(app: App, listener: () => void): Remove {
  let service = PlayerWindowService.getInstance();
  let unsubscribe = service?.onPlayersCameraChange(listener);
  const resubscribe = (): void => {
    const next = PlayerWindowService.getInstance();
    if (next === service) return;
    unsubscribe?.();
    service = next;
    unsubscribe = service?.onPlayersCameraChange(listener);
    listener();
  };
  const events = [
    app.workspace.on('active-leaf-change', resubscribe),
    app.workspace.on('layout-change', resubscribe),
  ];
  const stop = (): void => {
    if (!watches.delete(stop)) return;
    unsubscribe?.();
    for (const event of events) app.workspace.offref(event);
  };
  watches.add(stop);
  return stop;
}

/** Ends every `view.onPlayerFrameChange` watch, when Atlas unloads. */
export function releaseViewWatches(): void {
  for (const stop of [...watches]) stop();
}

/** The view half of `AtlasApi`: what players see, and where the GM looks. */
export function createViewAccess(app: App): {
  playerFrame: () => ViewRect | null;
  movePlayers: (centre: Point, options?: MoveOptions) => boolean;
  onPlayerFrameChange: (listener: () => void) => Remove;
  isTrueScale: () => boolean;
  camera: () => Camera | null;
  showCamera: (camera: Camera) => boolean;
} {
  return {
    playerFrame: (): ViewRect | null => {
      const tabId = activeTab(app);
      const service = PlayerWindowService.getInstance();
      return tabId && service ? service.playerViewFrame(tabId) : null;
    },

    movePlayers: (centre: Point, options?: MoveOptions): boolean => {
      const at = pointOf(centre);
      const tabId = activeTab(app);
      const service = PlayerWindowService.getInstance();
      if (!at || !tabId || !service) return false;
      // The same distinction the token half draws: while it is still
      // moving nothing is kept, so a companion feeding a position many
      // times a second leaves no trail of saved frames. The settling
      // call keeps it, as dropping the glass does.
      return options?.moving
        ? service.dragPlayersTo(tabId, at.x, at.y)
        : service.framePlayersOn(tabId, at.x, at.y);
    },

    onPlayerFrameChange: (listener: () => void): Remove => {
      if (typeof listener !== 'function') return () => undefined;
      return watchFrame(app, listener);
    },

    isTrueScale: (): boolean => PlayerWindowService.getInstance()?.isTrueScale() ?? false,

    camera: (): Camera | null => {
      const viewport = remoteMapView(app.workspace)?.serviceManager.getRendererService().getViewport();
      if (!viewport) return null;
      const { center, scale } = viewport;
      return cameraOf({ centerX: center.x, centerY: center.y, scale: scale.x });
    },

    showCamera: (camera: Camera): boolean => {
      const at = cameraOf(camera);
      const viewport = remoteMapView(app.workspace)?.serviceManager.getRendererService().getViewport();
      if (!at || !viewport) return false;
      showCamera(viewport, at);
      // The events Atlas' own render loop draws on; without them the
      // camera has moved and the screen has not (`TableMode` ends the
      // same way).
      viewport.emit('zoomed', { viewport, type: 'animate' });
      viewport.emit('moved', { viewport, type: 'animate' });
      return true;
    },
  };
}
