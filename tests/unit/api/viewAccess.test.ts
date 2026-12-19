import { afterEach, describe, expect, it, vi } from 'vitest';

const viewed = vi.hoisted(() => ({
  tabId: 'tab-1' as string | null,
  viewport: null as { center: { x: number; y: number }; scale: { x: number }; setZoom: (v: number) => void; moveCenter: (x: number, y: number) => void; emit: (name: string) => void } | null,
}));
vi.mock('../../../src/app/soundRemote/remoteMapView', () => ({
  remoteMapView: () => (viewed.tabId === null && viewed.viewport === null ? null : {
    tabMetaStore: { getState: () => ({ activeTabId: viewed.tabId }) },
    serviceManager: { getRendererService: () => ({ getViewport: () => viewed.viewport }) },
  }),
}));

const service = vi.hoisted(() => ({
  instance: null as unknown,
  calls: [] as string[],
}));
vi.mock('../../../src/app/services/PlayerWindowService', () => ({
  PlayerWindowService: { getInstance: () => service.instance },
}));

const { createViewAccess, releaseViewWatches } = await import('../../../src/app/api/viewAccess');

/** The workspace, keeping its handlers so a layout change can be fired. */
const fired: Array<() => void> = [];
const app = {
  workspace: {
    on: (_name: string, handler: () => void) => { fired.push(handler); return {}; },
    offref: () => undefined,
  },
} as never;
const layoutChanged = (): void => { for (const handler of [...fired]) handler(); };

/** Stands in for the service: records what it was asked to do. */
function playerWindow({ frame = { centerX: 100, centerY: 200, width: 800, height: 450 } as unknown, trueScale = true, accepts = true } = {}) {
  const listeners = new Set<() => void>();
  return {
    listeners,
    playerViewFrame: (tabId: string) => { service.calls.push(`frame:${tabId}`); return frame; },
    dragPlayersTo: (tabId: string, x: number, y: number) => { service.calls.push(`drag:${tabId}:${x},${y}`); return accepts; },
    framePlayersOn: (tabId: string, x: number, y: number) => { service.calls.push(`frame on:${tabId}:${x},${y}`); return accepts; },
    onPlayersCameraChange: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    isTrueScale: () => trueScale,
  };
}

afterEach(() => {
  releaseViewWatches();
  fired.length = 0;
  service.instance = null;
  service.calls = [];
  viewed.tabId = 'tab-1';
  viewed.viewport = null;
});

describe('the view half of the companion API', () => {
  it('reports the map area players see, of the tab the GM has in front', () => {
    service.instance = playerWindow();
    expect(createViewAccess(app).playerFrame()).toEqual({ centerX: 100, centerY: 200, width: 800, height: 450 });
    expect(service.calls).toEqual(['frame:tab-1']);
  });

  it('has no frame without a player window or without a tab in front', () => {
    expect(createViewAccess(app).playerFrame()).toBeNull();
    service.instance = playerWindow();
    viewed.tabId = null;
    expect(createViewAccess(app).playerFrame()).toBeNull();
  });

  it('moves players and leaves the GM camera alone', () => {
    // The whole point of this half: the glass, driven by a companion.
    // Nothing here touches the viewport.
    service.instance = playerWindow();
    viewed.viewport = { center: { x: 7, y: 8 }, scale: { x: 2 }, setZoom: () => undefined, moveCenter: () => { throw new Error('the GM camera was moved'); }, emit: () => undefined };
    expect(createViewAccess(app).movePlayers({ x: 500, y: 600 })).toBe(true);
    expect(service.calls).toEqual(['frame on:tab-1:500,600']);
    expect(createViewAccess(app).camera()).toEqual({ centerX: 7, centerY: 8, scale: 2 });
  });

  it('keeps a move only once it has come to rest', () => {
    // A companion feeding a position sixty times a second would
    // otherwise leave a saved frame for each, which is the reason the
    // token half draws the same distinction.
    service.instance = playerWindow();
    const view = createViewAccess(app);
    view.movePlayers({ x: 1, y: 2 }, { moving: true });
    view.movePlayers({ x: 3, y: 4 }, { moving: true });
    view.movePlayers({ x: 3, y: 4 });
    expect(service.calls).toEqual(['drag:tab-1:1,2', 'drag:tab-1:3,4', 'frame on:tab-1:3,4']);
  });

  it('refuses a place that is not one, rather than moving players to it', () => {
    service.instance = playerWindow();
    for (const bad of [null, undefined, {}, { x: 1 }, { x: Number.NaN, y: 0 }, { x: 0, y: Infinity }, { x: '1', y: '2' }]) {
      expect(createViewAccess(app).movePlayers(bad as never)).toBe(false);
    }
    expect(service.calls).toEqual([]);
  });

  it('passes on a refusal from the player window rather than claiming the move', () => {
    service.instance = playerWindow({ accepts: false });
    expect(createViewAccess(app).movePlayers({ x: 1, y: 2 })).toBe(false);
  });

  it('moves nothing without a player window', () => {
    expect(createViewAccess(app).movePlayers({ x: 1, y: 2 })).toBe(false);
    expect(createViewAccess(app).isTrueScale()).toBe(false);
  });

  it('tells a companion when the camera players see moves', () => {
    const window = playerWindow();
    service.instance = window;
    const heard = vi.fn();
    const stop = createViewAccess(app).onPlayerFrameChange(heard);
    expect(window.listeners.size).toBe(1);
    for (const listener of window.listeners) listener();
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    stop();
    expect(window.listeners.size).toBe(0);
  });

  it('subscribes to a player window that is opened later', () => {
    // There is no service until the first player window opens, so a
    // companion that subscribes at startup would otherwise hear
    // nothing for the rest of the session.
    const heard = vi.fn();
    createViewAccess(app).onPlayerFrameChange(heard);

    const window = playerWindow();
    service.instance = window;
    expect(window.listeners.size).toBe(0);

    layoutChanged();
    expect(window.listeners.size).toBe(1);
    // Told once on arrival, since what it is watching has changed.
    expect(heard).toHaveBeenCalledTimes(1);
    for (const listener of window.listeners) listener();
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it('does not resubscribe to the same player window on every event', () => {
    const window = playerWindow();
    service.instance = window;
    const heard = vi.fn();
    createViewAccess(app).onPlayerFrameChange(heard);
    layoutChanged();
    layoutChanged();
    expect(window.listeners.size).toBe(1);
    expect(heard).toHaveBeenCalledTimes(0);
  });

  it('ignores a listener that is not a function, and still gives something to call', () => {
    service.instance = playerWindow();
    expect(() => createViewAccess(app).onPlayerFrameChange(null as never)()).not.toThrow();
  });

  it('puts the GM camera where it is told, and draws it', () => {
    const calls: string[] = [];
    viewed.viewport = {
      center: { x: 0, y: 0 }, scale: { x: 1 },
      setZoom: (v) => calls.push(`setZoom:${v}`),
      moveCenter: (x, y) => calls.push(`moveCenter:${x},${y}`),
      emit: (name) => calls.push(`emit:${name}`),
    };
    expect(createViewAccess(app).showCamera({ centerX: 50, centerY: 60, scale: 1.5 })).toBe(true);
    // The zoom before the centre, because moveCenter places the
    // viewport by the scale it has; then the events the render loop
    // draws on.
    expect(calls).toEqual(['setZoom:1.5', 'moveCenter:50,60', 'emit:zoomed', 'emit:moved']);
  });

  it('refuses a camera that is not one, and one with no view to put it in', () => {
    const calls: string[] = [];
    viewed.viewport = {
      center: { x: 0, y: 0 }, scale: { x: 1 },
      setZoom: () => calls.push('setZoom'), moveCenter: () => calls.push('moveCenter'), emit: () => undefined,
    };
    const view = createViewAccess(app);
    for (const bad of [null, {}, { centerX: 0, centerY: 0 }, { centerX: 0, centerY: 0, scale: 0 },
                       { centerX: 0, centerY: 0, scale: Number.NaN }, { centerX: Infinity, centerY: 0, scale: 1 }]) {
      expect(view.showCamera(bad as never)).toBe(false);
    }
    expect(calls).toEqual([]);
    viewed.viewport = null;
    viewed.tabId = null;
    expect(createViewAccess(app).showCamera({ centerX: 1, centerY: 1, scale: 1 })).toBe(false);
    expect(createViewAccess(app).camera()).toBeNull();
  });

  it('reports true scale from the player window', () => {
    service.instance = playerWindow({ trueScale: false });
    expect(createViewAccess(app).isTrueScale()).toBe(false);
    service.instance = playerWindow({ trueScale: true });
    expect(createViewAccess(app).isTrueScale()).toBe(true);
  });
});
