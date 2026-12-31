import { expect, it } from 'vitest';
import { depthFragment, depthVertex } from '../../../src/app/pixi/token-renderer/look/depth/depthShader';
import { MAP_SHADOW_VERTEX, mapShadowFragment } from '../../../src/app/pixi/token-renderer/look/depth/mapShadowShader';

/** The code of a shader without its comments. */
const code = (shader: string): string => shader.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
const OUTLINES = ['live', 'mapped', 'combined'] as const;
const SHADERS = [
  ['body vertex', depthVertex(false)], ['whole vertex', depthVertex(true)], ['shadow vertex', MAP_SHADOW_VERTEX],
  ...OUTLINES.flatMap((outlines) => [
    [`body ${outlines}`, depthFragment(outlines, false)], [`whole ${outlines}`, depthFragment(outlines, true)], [`shadow ${outlines}`, mapShadowFragment(outlines)],
  ]),
] as const;

/** What `shader` asks of its uniforms, each with the number it is held against: `uHas.x > 0.5`. */
function asked(shader: string, sign: '<' | '>'): Set<string> {
  return new Set([...code(shader).matchAll(new RegExp(`\\b(u[A-Z]\\w*(?:\\.\\w+)?) ${sign} (\\d+\\.\\d+)`, 'g'))].map(([, uniform, limit]) => `${uniform} by ${Number(limit)}`));
}

/**
 * Windows hands shaders to Microsoft's compiler, which no test here can run. It ran out of stack and took Obsidian's
 * graphics process with it where a shader asked `uHas.x < 0.5` in a place it only reaches with `uHas.x > 0.5`.
 */
it.each(SHADERS)('holds no uniform against one number both ways: %s', (_name, shader) => {
  const above = asked(shader, '>');
  expect(above.size).toBeGreaterThan(0);
  expect([...asked(shader, '<')].filter((question) => above.has(question))).toEqual([]);
});

it.each(OUTLINES)('draws the ring at one place, as Windows compiles it anew for each, with %s outlines', (outlines) => {
  for (const whole of [true, false]) expect(code(depthFragment(outlines, whole)).match(/(?<!vec4 )drawnRing\(\)/g)).toHaveLength(1);
});

it.each(OUTLINES)('asks for shadows at one place, as Windows compiles lightLeft anew for each, with %s outlines', (outlines) => {
  for (const whole of [true, false]) expect(code(depthFragment(outlines, whole)).match(/(?<!vec3 )lightLeft\(/g)).toHaveLength(1);
});
