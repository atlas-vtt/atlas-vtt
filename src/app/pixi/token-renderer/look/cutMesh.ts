import { GlProgram, Mesh, Shader, UniformGroup, type Texture, type TextureSource } from 'pixi.js';
import { GLSL_VERSION } from '../../lighting/engine/glsl';
import { HIGHP } from '../../lighting/engine/gpu';
import { boxGeometry } from './clipGeometry';
import type { DrawnPart } from './lookParts';
import type { Placed } from './composedPictures';

const vertex = `${GLSL_VERSION}
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

/** The picture where the cutter is opaque, nothing past the cutter's box; in the mesh's tint and alpha (premultiplied). */
const fragment = `${GLSL_VERSION}
in vec2 vUV;
out vec4 finalColor;

uniform sampler2D uPicture;
uniform sampler2D uCutter;
uniform vec4 uCutterMap;
uniform vec4 uColor;

void main() {
  vec2 at = vUV * uCutterMap.zw + uCutterMap.xy;
  float inside = step(0.0, at.x) * step(at.x, 1.0) * step(0.0, at.y) * step(at.y, 1.0);
  finalColor = texture(uPicture, vUV) * (texture(uCutter, at).a * inside) * uColor;
}`;

let program: GlProgram | null = null;

/** Whether `texture` shows the whole of its source, as moving art does: the shader samples the source itself. */
export const wholeSource = (texture: Texture): boolean =>
  texture.frame.x === 0 && texture.frame.y === 0 && texture.frame.width === texture.source.width && texture.frame.height === texture.source.height;

/** Whether a picture and its cutter can be cut as they are drawn (`cutPart`): each the whole of its source. */
export const cutsLive = (picture: Placed, cutter: Placed): boolean => wholeSource(picture.texture) && wholeSource(cutter.texture);

/**
 * `picture` kept where `cutter` is opaque, cut as it is drawn, each frame: for art that moves, which a picture composed
 * once (`holdComposed`) would freeze. One draw of its own, but no pass and no texture made: the picture's source is
 * sampled as its frames arrive. Both must show the whole of their sources (`cutsLive`).
 */
export function cutPart(picture: Placed, cutter: Placed, label: string): DrawnPart {
  const map = new Float32Array([
    (picture.box.x - cutter.box.x) / cutter.box.width,
    (picture.box.y - cutter.box.y) / cutter.box.height,
    picture.box.width / cutter.box.width,
    picture.box.height / cutter.box.height,
  ]);
  program ??= GlProgram.from({ vertex, fragment, name: 'atlas-token-look-cut', preferredFragmentPrecision: HIGHP });
  const resources: Record<string, UniformGroup | TextureSource> = {
    cut: new UniformGroup({ uCutterMap: { value: map, type: 'vec4<f32>' } }),
    uPicture: picture.texture.source,
    uCutter: cutter.texture.source,
  };
  // The picture as its texture, so the blend follows how its source stores alpha.
  const mesh = new Mesh({ geometry: boxGeometry(picture.box), shader: new Shader({ glProgram: program, resources }), texture: picture.texture, label, eventMode: 'none' });
  return { view: mesh, x: 0, y: 0 };
}
