// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Graphics, Texture } from 'pixi.js';
import { OwnerPortrait } from '../../../src/app/pixi/token-renderer/hud/OwnerPortrait';
import { stubJsdomGraphics } from '../../mocks/jsdomGraphics';

let restoreGraphics: () => void;
beforeEach(() => { restoreGraphics = stubJsdomGraphics(); });
afterEach(() => { restoreGraphics(); vi.restoreAllMocks(); });

it('is drawn in the colour the view gives it, and anew once that is another', () => {
  const fill = vi.spyOn(Graphics.prototype, 'fill');
  const colours = (): unknown[] => fill.mock.calls.map(([style]) => style).filter((style) => typeof style === 'number');
  const portrait = new OwnerPortrait();
  const art = Texture.WHITE;
  portrait.show(art, 0, null, 0x16130f);
  portrait.show(art, 4, null, 0x16130f);
  portrait.show(art, 4, null, 0xf4eee1);
  expect(colours()).toEqual([0x16130f, 0xf4eee1]);
  portrait.destroy();
});
