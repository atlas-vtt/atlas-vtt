import { getDomHost } from '../../../../host/dom';
import { describeShaderFailures, shaderLinkFailures, startShaderLinks } from '../../../lighting/engine/shaderCheck';
import { rendererName } from '../../../utils/rendererName';
import { depthSources } from './depthPrograms';
import type { Outlines } from './placeGlsl';

/** How often the graphics process is asked whether it is done, in milliseconds. */
const ASKED_EVERY = 30;
const pause = (): Promise<void> => new Promise((done) => { window.setTimeout(done, ASKED_EVERY); });

/** A context apart from any view's. */
const ownContext = (): WebGL2RenderingContext | null => getDomHost().createCanvas(undefined, { width: 1, height: 1 }).getContext('webgl2');

let slow: boolean | null = null;
/**
 * Whether the browser takes seconds to compile the shaders of 3D tokens, and keeps what it compiled for every canvas:
 * Chromium on Direct3D, where they go through Microsoft's compiler. Firefox, which ends that name otherwise, keeps nothing.
 */
export function compilesSlowly(): boolean {
  if (slow !== null) return slow;
  const gl = ownContext();
  slow = gl !== null && namesDirect3D(rendererName(gl));
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return slow;
}
export const namesDirect3D = (renderer: string): boolean => renderer.endsWith(', D3D11)');

/**
 * Has the browser compile every program that reads outlines as `outlines` says, on threads of its own, and resolves once
 * they are done: PIXI then gets them in no time, where asking for them first stops the whole window for seconds. False
 * where they cannot be used. They are compiled on a canvas of their own, so a graphics process that dies of them is not
 * asked for them again as the map comes back.
 */
export async function linkAhead(outlines: Outlines): Promise<boolean> {
  const gl = ownContext();
  if (!gl) return true;
  // Without it asking whether they are done waits for them, as PIXI's asking would.
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const started = startShaderLinks(gl, depthSources(outlines));
  const done = (): boolean => !parallel || started.links.every(({ program }) => !program || gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === true);
  while (!gl.isContextLost() && !done()) await pause();
  const failures = shaderLinkFailures(started);
  if (failures.length > 0) console.error(`Atlas: tokens are drawn flat, this graphics device cannot draw them in 3D:\n${describeShaderFailures(failures)}`);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return failures.length === 0;
}
