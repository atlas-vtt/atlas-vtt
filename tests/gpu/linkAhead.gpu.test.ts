import { WebGLRenderer } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { depthPasses, depthProgram } from '../../src/app/pixi/token-renderer/look/depth/depthPrograms';
import { compilesSlowly, linkAhead, linkOutlines, namesDirect3D, releaseLinkContext } from '../../src/app/pixi/token-renderer/look/depth/linkAhead';

it.each(['mapped', 'combined', 'live'] as const)('links the programs of 3D tokens in the background, %s outlines', async (outlines) => {
  expect(await linkAhead(outlines)).toBe(true);
});

it('reports main (body + shadow) ready alongside whole, and skips unused passes for live', async () => {
  expect(depthPasses('live')).toEqual(['whole']);
  expect(depthPasses('mapped')).toEqual(['body', 'shadow', 'whole']);
  const stages: [string, boolean][] = [];
  try {
    expect(await linkOutlines('mapped', (stage, ok) => { stages.push([stage, ok]); })).toBe('linked');
  } finally {
    releaseLinkContext();
  }
  expect(stages).toEqual([['main', true], ['whole', true]]);
});

it('says no where a shader does not compile, and leaves the view its own context', async () => {
  const renderer = new WebGLRenderer();
  await renderer.init({ width: 8, height: 8 });
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const compile = vi.spyOn(WebGL2RenderingContext.prototype, 'shaderSource').mockImplementation(() => undefined);
  try {
    expect(await linkAhead('mapped')).toBe(false);
    expect(said).toHaveBeenCalledOnce();
  } finally {
    compile.mockRestore();
    said.mockRestore();
  }
  expect(renderer.gl.isContextLost()).toBe(false);
  renderer.destroy();
});

it('names its programs as before', () => {
  expect(depthProgram('body', 'mapped')).toBe(depthProgram('body', 'mapped'));
  expect(depthProgram('body', 'mapped')).not.toBe(depthProgram('whole', 'mapped'));
});

it.each([
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)', true],
  ['ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar', false],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)', false],
  ['ANGLE (AMD, AMD Radeon RX 9070 XT (radeonsi navi48 ACO), OpenGL ES 3.2)', false],
])('knows who compiles them slowly: %s', (renderer, slow) => {
  expect(namesDirect3D(renderer)).toBe(slow);
});

it('needs no waiting on this computer', () => {
  expect(compilesSlowly()).toBe(false);
});
