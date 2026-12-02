import { Filter, GlProgram, UniformGroup, defaultFilterVert } from 'pixi.js';
import { GM_HIDDEN_GLSL } from '../../fog/gmHiddenLook';
import { GLSL_VERSION } from '../lighting/engine/glsl';

/**
 * The GM's look of hidden ground (`GM_HIDDEN_GLSL`) over what the fog's mesh covers: the mesh draws
 * how much the fog covers into the filter's input, and the filter draws the picture beneath it
 * (`uBackTexture`) in the look, as far as the fog covers. A colour cannot be taken from a picture
 * by blending, only darkened or tinted, so the look reads the picture beneath: one copy of the part
 * of the screen the fog lies on per render, and only while the fog shows in the GM's view.
 */
const FRAGMENT = `${GLSL_VERSION}
precision highp float;
in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uBackTexture;
uniform float uStrength;
${GM_HIDDEN_GLSL}
void main() {
  float cover = texture(uTexture, vTextureCoord).a;
  vec3 beneath = texture(uBackTexture, vTextureCoord).rgb;
  finalColor = vec4(gmHidden(beneath, uStrength), 1.0) * cover;
}`;

let program: GlProgram | null = null;

export class FogGmLookFilter extends Filter {
  private readonly look: UniformGroup<{ uStrength: { value: number; type: 'f32' } }>;

  constructor() {
    const look = new UniformGroup({ uStrength: { value: 0.5, type: 'f32' } });
    super({
      glProgram: program ??= GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'atlas-fog-gm-look', preferredFragmentPrecision: 'highp' }),
      resources: { look },
      blendRequired: true,
      resolution: 'inherit',
    });
    this.look = look;
  }

  /** How strongly hidden ground is marked: the GM's fog opacity. */
  set strength(value: number) {
    if (this.look.uniforms.uStrength === value) return;
    this.look.uniforms.uStrength = value;
    this.look.update();
  }
}
