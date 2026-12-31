// @vitest-environment jsdom
import { Container, Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShownLook } from '../../../src/app/tokenLooks/shownLook';
import { PLAIN_LOOK } from '../../helpers/lookFixtures';

const browser = vi.hoisted(() => ({ slow: true, asked: [] as { outlines: string; answer: (linked: boolean) => void }[] }));
vi.mock('../../../src/app/pixi/token-renderer/look/depth/linkAhead', () => ({
  compilesSlowly: () => browser.slow,
  linkAhead: (outlines: string) => new Promise<boolean>((answer) => { browser.asked.push({ outlines, answer }); }),
}));

const LOOK: ShownLook = Object.freeze({ ...PLAIN_LOOK, ring: null, depth: true });

describe('a browser that compiles the shaders of 3D tokens slowly', () => {
  const drawings: { destroy(): void }[] = [];
  beforeEach(() => { vi.resetModules(); browser.slow = true; browser.asked.length = 0; });
  afterEach(() => { for (const drawing of drawings.splice(0)) drawing.destroy(); });

  /** A token of its own scene shaded at `level`, from modules that know of no program yet. */
  async function token(level: 'fine' | 'medium' = 'fine') {
    const { TokenLookDrawing } = await import('../../../src/app/pixi/token-renderer/look/TokenLookDrawing');
    const { shadeTokens } = await import('../../../src/app/pixi/token-renderer/look/depth/sceneLights');
    const { DEPTH_PART_LABEL } = await import('../../../src/app/pixi/token-renderer/look/depth/depthPart');
    const scene = new Container();
    const redrawn = vi.fn();
    const drawing = new TokenLookDrawing(redrawn);
    drawings.push(drawing);
    scene.addChild(drawing.behind, drawing.front);
    shadeTokens(scene, level);
    drawing.draw({ look: LOOK, diameter: 100, inset: 0, ringScale: 1, colour: null, art: Texture.WHITE, rotation: 0 });
    return { redrawn, shade: (to: 'fine' | 'medium' | 'off') => shadeTokens(scene, to), deep: () => drawing.behind.getChildByLabel(DEPTH_PART_LABEL) !== null };
  }
  const answer = async (linked: boolean): Promise<void> => { browser.asked.at(-1)!.answer(linked); await new Promise((done) => { setTimeout(done, 0); }); };

  it('draws a token flat until its programs are there, and with depth by itself from then on', async () => {
    const { deep, redrawn } = await token();
    await vi.waitFor(() => expect(browser.asked.map(({ outlines }) => outlines)).toEqual(['mapped']));
    expect(deep()).toBe(false);
    await answer(true);
    expect(deep()).toBe(true);
    expect(redrawn).toHaveBeenCalledTimes(1);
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
});
