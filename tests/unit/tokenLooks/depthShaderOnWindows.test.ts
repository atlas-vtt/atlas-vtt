import { expect, it } from 'vitest';
import { depthFragment } from '../../../src/app/pixi/token-renderer/look/depth/depthShader';
import { mapShadowFragment } from '../../../src/app/pixi/token-renderer/look/depth/mapShadowShader';

/** The code of a shader without its comments. */
const code = (shader: string): string => shader.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const OUTLINES = ['live', 'mapped', 'combined'] as const;

/**
 * Windows hands shaders to Microsoft's compiler, which no test here can run. It ran out of stack and took Obsidian's
 * graphics process with it where a shader asked `uHas.x < 0.5` in a place it only reaches with `uHas.x > 0.5`.
 */
it.each(OUTLINES)('asks for the ring in one way only, with %s outlines', (outlines) => {
  for (const fragment of [depthFragment(outlines, true), depthFragment(outlines, false), mapShadowFragment(outlines)]) {
    expect(code(fragment).match(/uHas(?:\.[xr]|\[0\])[^;]*;/g)).toEqual(['uHas.x > 0.5;']);
  }
});

it.each(OUTLINES)('draws the ring at one place, as Windows compiles it anew for each, with %s outlines', (outlines) => {
  for (const whole of [true, false]) expect(code(depthFragment(outlines, whole)).match(/(?<!vec4 )drawnRing\(\)/g)).toHaveLength(1);
});
