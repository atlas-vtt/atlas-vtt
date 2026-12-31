// @vitest-environment jsdom
import { Container, Texture, type TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkOutcome, LinkStage } from '../../../src/app/pixi/token-renderer/look/depth/linkAhead';
import type { ShownLook } from '../../../src/app/tokenLooks/shownLook';
import { PLAIN_LOOK } from '../../helpers/lookFixtures';

interface AskedLink {
  outlines: string;
  onStage?: ((stage: LinkStage, linked: boolean) => void) | undefined;
  finish: (outcome: LinkOutcome) => void;
}
const browser = vi.hoisted(() => ({
  slow: true,
  readable: true,
  released: 0,
  asked: [] as AskedLink[],
}));
vi.mock('../../../src/app/pixi/token-renderer/look/depth/linkAhead', () => ({
  compilesSlowly: () => browser.slow,
  releaseLinkContext: () => { browser.released++; },
  linkOutlines: (outlines: string, onStage?: (stage: LinkStage, linked: boolean) => void) =>
    new Promise<LinkOutcome>((finish) => { browser.asked.push({ outlines, onStage, finish }); }),
}));
vi.mock('../../../src/app/pixi/token-renderer/look/depth/shadeMaps', async (actual) => {
  const real = await actual<typeof import('../../../src/app/pixi/token-renderer/look/depth/shadeMaps')>();
  return { ...real, shadeOf: (): TextureSource | null => (browser.readable ? Texture.WHITE.source : null) };
});

const LOOK: ShownLook = Object.freeze({ ...PLAIN_LOOK, ring: null, depth: true });

describe('a browser that compiles the shaders of 3D tokens slowly', () => {
  const drawings: { destroy(): void }[] = [];
  beforeEach(() => {
    vi.resetModules();
    browser.slow = true;
    browser.readable = true;
    browser.released = 0;
    browser.asked.length = 0;
  });
  afterEach(() => { for (const drawing of drawings.splice(0)) drawing.destroy(); });

  /** A token of its own scene shaded at `level`, from modules that know of no program yet. */
  async function token(level: 'fine' | 'medium' = 'fine') {
    const { TokenLookDrawing } = await import('../../../src/app/pixi/token-renderer/look/TokenLookDrawing');
    const { shadeTokens } = await import('../../../src/app/pixi/token-renderer/look/depth/sceneLights');
    const { DEPTH_PART_LABEL } = await import('../../../src/app/pixi/token-renderer/look/depth/depthPart');
    const { wholeProgramReady } = await import('../../../src/app/pixi/token-renderer/look/depth/programsReady');
    const scene = new Container();
    const redrawn = vi.fn();
    const drawing = new TokenLookDrawing(redrawn);
    drawings.push(drawing);
    scene.addChild(drawing.behind, drawing.front);
    shadeTokens(scene, level);
    drawing.draw({ look: LOOK, diameter: 100, inset: 0, ringScale: 1, colour: null, art: Texture.WHITE, rotation: 0 });
    return {
      redrawn,
      wholeReady: (outlines: 'mapped' | 'combined' | 'live') => wholeProgramReady(outlines),
      shade: (to: 'fine' | 'medium' | 'off') => shadeTokens(scene, to),
      deep: () => drawing.behind.getChildByLabel(DEPTH_PART_LABEL) !== null,
    };
  }
  const flush = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
  const answer = async (linked: boolean): Promise<void> => {
    const cur = browser.asked.at(-1)!;
    cur.onStage?.('main', linked);
    cur.onStage?.('whole', linked);
    cur.finish(linked ? 'linked' : 'failed');
    await flush();
  };

  it('turns opaque tokens 3D as soon as body + shadow finish, before whole is ready, and releases the context after the queue', async () => {
    const { deep, redrawn, wholeReady } = await token();
    await vi.waitFor(() => expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['mapped']));
    expect(deep()).toBe(false);
    expect(wholeReady('mapped')).toBe(false);

    // Body + shadow finish first: opaque token turns 3D immediately while whole is still linking.
    browser.asked[0]!.onStage?.('main', true);
    expect(deep()).toBe(true);
    expect(wholeReady('mapped')).toBe(false);
    expect(redrawn).toHaveBeenCalledTimes(1);

    // Whole finishes next.
    browser.asked[0]!.onStage?.('whole', true);
    browser.asked[0]!.finish('linked');
    await flush();
    expect(wholeReady('mapped')).toBe(true);

    // Finish remaining queued sets and verify shared probe context is released once.
    await answer(true);
    await answer(true);
    expect(browser.released).toBe(1);
  });

  it('keeps an unreadable-texture token flat until live is ready instead of blocking on whole-live', async () => {
    browser.readable = false;
    const { deep } = await token();
    await vi.waitFor(() => expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['mapped']));
    await answer(true);
    // Mapped finished, but texture pixels cannot be read so token stays flat until live finishes.
    expect(deep()).toBe(false);
    await answer(true); // combined
    expect(deep()).toBe(false);
    await answer(true); // live
    expect(deep()).toBe(true);
  });

  it('leaves tokens flat where the programs cannot be used, and asks for them once', async () => {
    const { deep, shade } = await token();
    await vi.waitFor(() => expect(browser.asked).toHaveLength(1));
    for (let set = 0; set < 3; set++) await answer(false);
    expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['mapped', 'combined', 'live']);
    shade('medium');
    shade('fine');
    expect(deep()).toBe(false);
    expect(browser.asked).toHaveLength(3);
  });

  it('stops asking after a GPU process crash rather than crashing repeatedly on the remaining sets', async () => {
    const { deep } = await token();
    await vi.waitFor(() => expect(browser.asked).toHaveLength(1));
    browser.asked[0]!.finish('crashed');
    await flush();
    expect(deep()).toBe(false);
    expect(browser.asked).toHaveLength(1);
    expect(browser.released).toBe(1);
  });

  it('retries after a transient context loss (sleep/hidden) or unavailable context instead of refusing forever or turning 3D prematurely', async () => {
    const { deep, shade } = await token();
    await vi.waitFor(() => expect(browser.asked).toHaveLength(1));
    browser.asked[0]!.finish('retry');
    await flush();
    expect(deep()).toBe(false);
    // Finish combined & live with unavailable so queue drains.
    browser.asked[1]!.finish('unavailable');
    await flush();
    browser.asked[2]!.finish('unavailable');
    await flush();
    expect(deep()).toBe(false);
    // Switching quality triggers a fresh attempt (combined first, then mapped).
    shade('medium');
    shade('fine');
    await vi.waitFor(() => expect(browser.asked).toHaveLength(4));
    await answer(true); // combined
    await answer(true); // mapped
    expect(deep()).toBe(true);
  });

  it('gets the programs of the chosen quality first, and is flat again until those of another are there', async () => {
    const { deep, shade } = await token('medium');
    await vi.waitFor(() => expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['combined']));
    await answer(true);
    expect(deep()).toBe(true);
    shade('fine');
    expect(deep()).toBe(false);
    await answer(true);
    expect(deep()).toBe(true);
  });

  it('asks for nothing while 3D tokens are off, and nothing anywhere else', async () => {
    const off = await token();
    browser.asked.length = 0;
    vi.resetModules();
    browser.slow = false;
    const elsewhere = await token();
    expect(elsewhere.deep()).toBe(true);
    expect(browser.asked).toEqual([]);
    off.shade('off');
    expect(off.deep()).toBe(false);
  });

  it('requests a render through shadeTokensBy when programs finish so demand-rendered views (like the players page) show 3D tokens', async () => {
    const { TokenLookDrawing } = await import('../../../src/app/pixi/token-renderer/look/TokenLookDrawing');
    const { shadeTokensBy } = await import('../../../src/app/pixi/token-renderer/look/depth/sceneLights');
    const { LIGHTING_QUALITY } = await import('../../../src/app/lighting/lightingQuality');
    const scene = new Container();
    const redraw = vi.fn();
    const stop = shadeTokensBy(scene, { current: () => LIGHTING_QUALITY.high, onChange: () => () => undefined }, redraw);
    const drawing = new TokenLookDrawing(() => undefined);
    drawings.push(drawing);
    scene.addChild(drawing.behind, drawing.front);
    drawing.draw({ look: LOOK, diameter: 100, inset: 0, ringScale: 1, colour: null, art: Texture.WHITE, rotation: 0 });
    await vi.waitFor(() => expect(browser.asked).toHaveLength(1));
    expect(redraw).not.toHaveBeenCalled();
    await answer(true);
    expect(redraw).toHaveBeenCalled();
    stop();
  });

  it('starts compiling before any token art loads when warmSceneTokens is called, and does nothing while shadows are off', async () => {
    const { shadeTokens, warmSceneTokens } = await import('../../../src/app/pixi/token-renderer/look/depth/sceneLights');
    const offScene = new Container();
    shadeTokens(offScene, 'off');
    warmSceneTokens(offScene);
    await flush();
    expect(browser.asked).toEqual([]);

    const onScene = new Container();
    shadeTokens(onScene, 'medium');
    warmSceneTokens(onScene);
    await vi.waitFor(() => expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['combined']));
  });
});
