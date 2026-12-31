import type { GlProgram } from 'pixi.js';
import type { EngineShaderSource } from '../../../lighting/engine/engineShaders';
import { engineProgram } from '../../../lighting/engine/gpu';
import { depthFragment, depthVertex } from './depthShader';
import { MAP_SHADOW_VERTEX, mapShadowFragment } from './mapShadowShader';
import type { Outlines } from './placeGlsl';

/** What a mesh of a token draws: all of it, or its body and its shadow on the map apart. */
export type DepthPass = 'whole' | 'body' | 'shadow';
const PASSES: readonly DepthPass[] = ['body', 'shadow', 'whole'];

const programs = new Map<string, GlProgram>();

function sourceOf(pass: DepthPass, outlines: Outlines): EngineShaderSource {
  const [vertex, fragment] = pass === 'shadow' ? [MAP_SHADOW_VERTEX, mapShadowFragment(outlines)] : [depthVertex(pass === 'whole'), depthFragment(outlines, pass === 'whole')];
  return { vertex, fragment, name: `atlas-token-${pass}-${outlines}` };
}

/** The shaders of every program that draws tokens whose outlines are read as `outlines` says. */
export const depthSources = (outlines: Outlines): EngineShaderSource[] => PASSES.map((pass) => sourceOf(pass, outlines));

/** The program that draws `pass` of tokens whose outlines are read as `outlines` says, compiled as the first of them is drawn. */
export function depthProgram(pass: DepthPass, outlines: Outlines): GlProgram {
  const key = `${pass}-${outlines}`;
  let program = programs.get(key);
  if (!program) programs.set(key, program = engineProgram(sourceOf(pass, outlines)));
  return program;
}
