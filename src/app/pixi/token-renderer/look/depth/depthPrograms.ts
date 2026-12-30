import { GlProgram } from 'pixi.js';
import { HIGHP } from '../../../lighting/engine/gpu';
import { depthFragment, depthVertex } from './depthShader';
import { MAP_SHADOW_VERTEX, mapShadowFragment } from './mapShadowShader';
import type { Outlines } from './placeGlsl';

/** What a mesh of a token draws: all of it, or its body and its shadow on the map apart. */
export type DepthPass = 'whole' | 'body' | 'shadow';

const programs = new Map<string, GlProgram>();

/** The program that draws `pass` of tokens whose outlines are read as `outlines` says, compiled as the first of them is drawn. */
export function depthProgram(pass: DepthPass, outlines: Outlines): GlProgram {
  const key = `${pass}-${outlines}`;
  let program = programs.get(key);
  if (!program) {
    const [vertex, fragment] = pass === 'shadow' ? [MAP_SHADOW_VERTEX, mapShadowFragment(outlines)] : [depthVertex(pass === 'whole'), depthFragment(outlines, pass === 'whole')];
    program = GlProgram.from({ vertex, fragment, name: `atlas-token-${key}`, preferredFragmentPrecision: HIGHP });
    programs.set(key, program);
  }
  return program;
}
