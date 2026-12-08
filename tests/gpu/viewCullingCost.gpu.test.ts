import type { Container, Renderer, RenderGroup } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openCullingScene, type CullingScene } from '../helpers/cullingScene';

vi.mock('events', async () => import('eventemitter3'));

const PANE = 1024;
/** The crowd of the engine round's bench: a large map, with about fifty of its tokens in view. */
const CROWD = { tokens: 1000, pins: 300, world: { width: 7000, height: 11000 } };
const DRAW_CALLS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const;

/** The display objects a render submits: those with something to draw whose every ancestor is drawn. */
function submitted(node: Container): number {
  if (!node.visible || !node.renderable || node.culled || !node.includeInBuild) return 0;
  let count = (node as Container & { renderPipeId?: string }).renderPipeId ? 1 : 0;
  for (const child of node.children) count += submitted(child);
  return count;
}

/** The draw calls `run` makes on `gl`. */
function draws(gl: WebGL2RenderingContext, run: () => void): number {
  const calls = gl as unknown as Record<(typeof DRAW_CALLS)[number], (...args: unknown[]) => void>;
  const originals = DRAW_CALLS.map((name) => calls[name]);
  let count = 0;
  DRAW_CALLS.forEach((name, i) => {
    calls[name] = (...args: unknown[]): void => {
      count++;
      originals[i]!.apply(gl, args);
    };
  });
  try {
    run();
  } finally {
    DRAW_CALLS.forEach((name, i) => {
      calls[name] = originals[i]!;
    });
  }
  return count;
}

interface Cost {
  objects: number;
  draws: number;
  /** Main thread milliseconds of each of 21 renders after a one pixel pan, the GPU's work waited for. */
  panMs: number[];
}

/** What a render of the GM's view costs as the stage stands. */
function cost(s: CullingScene): Cost {
  const { app } = s;
  const gl = (app.renderer as Renderer & { gl: WebGL2RenderingContext }).gl;
  const viewport = s.view.getViewportInstance()!;
  app.renderer.render(app.stage);
  const count = draws(gl, () => app.renderer.render(app.stage));
  const times: number[] = [];
  for (let i = 0; i < 21; i++) {
    viewport.x += i % 2 === 0 ? 1 : -1;
    const start = performance.now();
    app.renderer.render(app.stage);
    gl.finish();
    times.push(performance.now() - start);
  }
  return { objects: submitted(app.stage), draws: count, panMs: times };
}

describe('what a crowded scene costs a render with culling', () => {
  let scene: CullingScene | null = null;
  afterEach(() => {
    scene?.close();
    scene = null;
  });

  it('submits and draws a fraction of what it did with 1,000 tokens and 300 pins and about fifty tokens in view', async () => {
    const s = scene = await openCullingScene({ size: PANE, ...CROWD });
    const viewport = s.view.getViewportInstance()!;
    viewport.setZoom(0.5, true);
    viewport.moveCenter(CROWD.world.width / 2, CROWD.world.height / 2);
    s.frames(3);
    const camera = viewport.getVisibleBounds();
    const tokens = s.store.getState().objects.tokens;
    const inView = s.ids.filter((id) => camera.contains(tokens[id]!.x, tokens[id]!.y)).length;
    const drawnTokens = s.ids.length - s.culledTokens().length;
    const culled = cost(s);
    const whole = s.withoutCulling(() => cost(s));
    console.info([
      `${CROWD.tokens} named tokens and ${CROWD.pins} named pins over ${CROWD.world.width} × ${CROWD.world.height} px, pane ${PANE} px at zoom 0.5:`,
      `${inView} tokens in the camera, ${drawnTokens} drawn with the margin.`,
      `Display objects submitted per render: ${whole.objects} without culling, ${culled.objects} with it.`,
      `Draw calls per render: ${whole.draws} without culling, ${culled.draws} with it.`,
      'Main thread per render after a one pixel pan, gl.finish included, in order (this machine, headless Chromium):',
      `  without culling: ${whole.panMs.map((ms) => ms.toFixed(1)).join(' ')}`,
      `  with culling: ${culled.panMs.map((ms) => ms.toFixed(1)).join(' ')}`,
    ].join('\n'));
    expect(inView).toBeGreaterThan(30);
    expect(inView).toBeLessThan(90);
    // The drawn area is the camera's with half of it on every side: four times its area.
    expect(culled.objects * 4).toBeLessThan(whole.objects);
    expect(culled.draws * 3).toBeLessThan(whole.draws);
  });

  it('walks only the drawn tokens for each pointer move, and rebuilds instructions of only what is drawn for a hover and a click', async () => {
    const s = scene = await openCullingScene({ size: PANE, ...CROWD });
    const { app } = s;
    const viewport = s.view.getViewportInstance()!;
    viewport.setZoom(0.5, true);
    viewport.moveCenter(CROWD.world.width / 2, CROWD.world.height / 2);
    s.frames(3);
    const canvas = app.canvas;
    const send = (type: string, x: number, y: number): void => {
      const screen = viewport.toScreen(x, y);
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rect.left + screen.x, clientY: rect.top + screen.y, button: 0, buttons: type === 'pointermove' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
    };
    const boundary = app.renderer.events.rootBoundary as unknown as { _interactivePrune(container: Container): boolean };
    /** The containers PIXI's event boundary looks at for one move of the pointer to (`x`, `y`). */
    const walked = (x: number, y: number): number => {
      const prune = vi.spyOn(boundary, '_interactivePrune');
      try {
        send('pointermove', x, y);
        return prune.mock.calls.length;
      } finally {
        prune.mockRestore();
      }
    };
    const system = (app.renderer as unknown as { renderGroup: { _buildInstructions(group: RenderGroup, pipes: unknown): void } }).renderGroup;
    /** The render groups whose instructions `run` builds anew, by their root's label, with what each submits. */
    const rebuilt = (run: () => void): string[] => {
      const build = vi.spyOn(system, '_buildInstructions');
      try {
        run();
        return build.mock.calls.map(([group]) => `${group.root.label || 'unnamed'} (${ownSubmitted(group.root)})`);
      } finally {
        build.mockRestore();
      }
    };
    const center = viewport.center;
    const tokens = s.store.getState().objects.tokens;
    // Two tokens near the middle, one for each run: a token's first hover makes what it shows, the next ones only show it.
    const [first, second] = s.ids.map((id) => tokens[id]!).sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y));
    const empty = { x: center.x + 7, y: center.y - 600 };
    const gesture = (target: { x: number; y: number }): { walk: number; hover: string[]; click: string[] } => {
      const walk = walked(empty.x, empty.y);
      s.frames(2);
      const hover = rebuilt(() => {
        send('pointermove', target.x, target.y);
        s.frames(1);
      });
      const click = rebuilt(() => {
        send('pointerdown', target.x, target.y);
        send('pointerup', target.x, target.y);
        s.frames(1);
      });
      send('pointermove', empty.x, empty.y);
      s.store.getState().setSelection([]);
      s.frames(3);
      return { walk, hover, click };
    };
    const culled = gesture(first!);
    const whole = s.withoutCulling(() => gesture(second!));
    console.info([
      `Containers PIXI's event boundary looks at for one pointer move: ${whole.walk} without culling, ${culled.walk} with it.`,
      `Instructions built anew for the first hover of a token, by render group (what it submits): without culling ${whole.hover.join(', ') || 'none'}; with it ${culled.hover.join(', ') || 'none'}.`,
      `For a click that selects the token: without culling ${whole.click.join(', ') || 'none'}; with it ${culled.click.join(', ') || 'none'}.`,
    ].join('\n'));
    // Each token left out still costs the walk one look, at its root.
    expect(culled.walk * 2).toBeLessThan(whole.walk);
    const tokenList = (groups: string[]): number => Number(/tokenContainer \((\d+)\)/.exec(groups.join(' '))?.[1] ?? Number.NaN);
    expect(tokenList(culled.click) * 3).toBeLessThan(tokenList(whole.click));
    expect(s.store.getState().selectedIds).toEqual([]);
  });
});

/** What a render group submits itself, nested render groups left to their own lists. */
function ownSubmitted(root: Container): number {
  let count = 0;
  const visit = (node: Container): void => {
    if (!node.visible || !node.renderable || node.culled || !node.includeInBuild) return;
    if ((node as Container & { renderPipeId?: string }).renderPipeId) count++;
    for (const child of node.children) if (!child.renderGroup) visit(child);
  };
  visit(root);
  return count;
}
