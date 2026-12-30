// @vitest-environment jsdom
import { Container, Texture } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, type Locale } from '../../../src/app/i18n/languages';
import { belowQuality, LIGHTING_QUALITY, type LightingQualitySource, type TokenShadows } from '../../../src/app/lighting/lightingQuality';
import { BelowTokens } from '../../../src/app/pixi/lighting/levels/BelowTokens';
import { TokenLookDrawing, type LookDraw } from '../../../src/app/pixi/token-renderer/look/TokenLookDrawing';
import { DEPTH_PART_LABEL } from '../../../src/app/pixi/token-renderer/look/depth/depthPart';
import { shadeTokens, shadeTokensBy } from '../../../src/app/pixi/token-renderer/look/depth/sceneLights';
import { ART_PART_LABEL } from '../../../src/app/pixi/token-renderer/look/lookParts';
import type { ShownLook } from '../../../src/app/tokenLooks/shownLook';
import type { TokenEntity } from '../../../src/app/types';
import { installTestLooks, PLAIN_LOOK } from '../../helpers/lookFixtures';

const DEPTH_LOOK: ShownLook = Object.freeze({ ...PLAIN_LOOK, ring: null, depth: true });
const drawInput = (look: ShownLook = DEPTH_LOOK): LookDraw => ({
  look, diameter: 100, inset: 0, ringScale: 1, colour: null, art: Texture.WHITE, rotation: 0.4,
});
const hasDepth = (drawing: TokenLookDrawing): boolean => drawing.behind.getChildByLabel(DEPTH_PART_LABEL) !== null;
const hasFlatArt = (drawing: TokenLookDrawing): boolean => drawing.behind.getChildByLabel(ART_PART_LABEL) !== null;

describe('Token shadows set to Off', () => {
  const cleanup: (() => void)[] = [];
  afterEach(() => {
    while (cleanup.length) cleanup.pop()!();
    shadeTokens(new Container(), 'fine');
  });

  it('draws 3D tokens flat at once, back and forth, leaving the look untouched', () => {
    const scene = new Container();
    const token = new Container();
    const redrawn = vi.fn();
    const drawing = new TokenLookDrawing(redrawn);
    token.addChild(drawing.behind, drawing.front);
    scene.addChild(token);
    cleanup.push(() => { drawing.destroy(); scene.destroy({ children: true }); });

    shadeTokens(scene, 'fine');
    drawing.draw(drawInput());
    expect(hasDepth(drawing)).toBe(true);
    expect(hasFlatArt(drawing)).toBe(false);
    expect(drawing.drawn?.look.depth).toBe(true);

    shadeTokens(scene, 'off');
    expect(hasDepth(drawing)).toBe(false);
    expect(hasFlatArt(drawing)).toBe(true);
    expect(drawing.drawn?.look.depth).toBe(true);
    expect(drawing.behind.getChildByLabel(ART_PART_LABEL)?.rotation).toBeCloseTo(0.4);
    expect(redrawn).toHaveBeenCalledTimes(1);

    // Switching back to 3D restores the depth mesh at once.
    shadeTokens(scene, 'coarse');
    expect(hasDepth(drawing)).toBe(true);
    expect(hasFlatArt(drawing)).toBe(false);
    expect(redrawn).toHaveBeenCalledTimes(2);
  });

  it('draws a newly placed token flat as soon as it joins an Off scene, and via render fallback if a layer joins later', () => {
    const scene = new Container();
    shadeTokens(scene, 'off');
    const token = new Container();
    const drawing = new TokenLookDrawing(() => undefined);
    token.addChild(drawing.behind, drawing.front);
    cleanup.push(() => { drawing.destroy(); scene.destroy({ children: true }); });

    // Built before it joins its scene: flat from the start, as the last scene was shaded, so nothing is prepared in vain.
    drawing.draw(drawInput());
    expect(hasDepth(drawing)).toBe(false);
    scene.addChild(token);
    expect(hasDepth(drawing)).toBe(false);
    expect(hasFlatArt(drawing)).toBe(true);

    // The scene it joins has the last word.
    const deep = new Container();
    shadeTokens(deep, 'fine');
    shadeTokens(new Container(), 'off');
    const other = new Container();
    const otherDrawing = new TokenLookDrawing(() => undefined);
    other.addChild(otherDrawing.behind, otherDrawing.front);
    cleanup.push(() => { otherDrawing.destroy(); deep.destroy({ children: true }); });
    otherDrawing.draw(drawInput());
    expect(hasDepth(otherDrawing)).toBe(false);
    deep.addChild(other);
    expect(hasDepth(otherDrawing)).toBe(true);

    // In a preview no scene is above it, only what carries it: as the device has it, nothing prepared in vain.
    const carrier = new Container();
    const ghost = new Container();
    const ghostDrawing = new TokenLookDrawing(() => undefined);
    ghost.addChild(ghostDrawing.behind, ghostDrawing.front);
    carrier.addChild(ghost);
    cleanup.push(() => ghostDrawing.destroy());
    ghostDrawing.draw(drawInput());
    expect(hasDepth(ghostDrawing)).toBe(false);

    // Placed in a detached layer that joins the scene later: first render flips it flat.
    shadeTokens(new Container(), 'fine');
    const layer = new Container();
    const late = new Container();
    const lateDrawing = new TokenLookDrawing(() => undefined);
    late.addChild(lateDrawing.behind, lateDrawing.front);
    layer.addChild(late);
    lateDrawing.draw(drawInput());
    cleanup.push(() => lateDrawing.destroy());
    expect(hasDepth(lateDrawing)).toBe(true);
    scene.addChild(layer);
    expect(lateDrawing.behind.onRender).toBeTypeOf('function');
    lateDrawing.behind.onRender?.({} as never);
    expect(hasDepth(lateDrawing)).toBe(false);
    expect(hasFlatArt(lateDrawing)).toBe(true);
  });

  it('keeps floors below 3D under Balanced and draws them flat only when the choice is Off', () => {
    const looks = installTestLooks({ hero: DEPTH_LOOK }, null);
    cleanup.push(() => looks.restore());
    const hero: TokenEntity = { id: 'hero', kind: 'token', imagePath: 'h.png', x: 0, y: 0 };
    const art = { hold: () => ({ texture: Promise.resolve(Texture.WHITE), setSeen: () => undefined, onReplaced: () => undefined, release: () => undefined }) };

    const openBelow = (quality: ReturnType<typeof belowQuality>): { world: Container; onArt: ReturnType<typeof vi.fn>; hasDepthChild: () => boolean } => {
      const world = new Container();
      const onArt = vi.fn();
      const below = new BelowTokens(art, onArt);
      world.addChild(below.view);
      shadeTokens(world, quality.tokenShadows);
      below.sync({ hero }, 70, 1);
      cleanup.push(() => { below.destroy(); world.destroy({ children: true }); });
      return { world, onArt, hasDepthChild: () => below.view.children[0]!.children[0]!.getChildByLabel(DEPTH_PART_LABEL) !== null };
    };

    const balanced = openBelow(belowQuality(LIGHTING_QUALITY.balanced));
    expect(balanced.hasDepthChild()).toBe(true);

    const saver = openBelow(belowQuality(LIGHTING_QUALITY.saver));
    expect(saver.hasDepthChild()).toBe(false);

    const highOff = openBelow(belowQuality({ ...LIGHTING_QUALITY.high, tokenShadows: 'off' }));
    expect(highOff.hasDepthChild()).toBe(false);

    // Switching directly on the floor below redraws its tokens and dirties its snapshot.
    balanced.onArt.mockClear();
    shadeTokens(balanced.world, 'off');
    expect(balanced.hasDepthChild()).toBe(false);
    expect(balanced.onArt).toHaveBeenCalledTimes(1);
  });

  it('propagates through shadeTokensBy to unlit scenes and redraws (including player window capture)', () => {
    let level: TokenShadows = 'fine';
    const listeners = new Set<() => void>();
    const quality: LightingQualitySource = {
      current: () => ({ ...LIGHTING_QUALITY.high, tokenShadows: level }),
      onChange: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
    const scene = new Container();
    const token = new Container();
    const drawing = new TokenLookDrawing(() => undefined);
    token.addChild(drawing.behind, drawing.front);
    scene.addChild(token);
    const redraw = vi.fn();
    const stop = shadeTokensBy(scene, quality, redraw);
    cleanup.push(() => { stop(); drawing.destroy(); scene.destroy({ children: true }); });

    drawing.draw(drawInput());
    expect(hasDepth(drawing)).toBe(true);

    level = 'off';
    for (const listener of listeners) listener();
    expect(hasDepth(drawing)).toBe(false);
    expect(redraw).toHaveBeenCalledTimes(1);

    level = 'medium';
    for (const listener of listeners) listener();
    expect(hasDepth(drawing)).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it('names the switch and its two sides in all 8 locales', () => {
    const locales = Object.keys(TRANSLATIONS) as Locale[];
    expect(locales).toHaveLength(8);
    for (const locale of locales) {
      const messages = TRANSLATIONS[locale];
      expect(messages['graphics.tokenDepth'], locale).toBeTruthy();
      expect(messages['graphics.tokenDepthOff'], locale).not.toBe(messages['graphics.tokenDepthOn']);
    }
  });
});
