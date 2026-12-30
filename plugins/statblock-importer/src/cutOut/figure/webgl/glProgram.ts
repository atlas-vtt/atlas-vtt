import type { Bend } from '../network/kernels';
import { fragmentShader, VERTEX, type ShaderName } from './shaders';

/** What a shader is given: whole numbers one to four together, and textures. */
export type Uniforms = Readonly<Record<string, number | readonly number[] | WebGLTexture>>;

function compiled(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('No shader could be made.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** The shaders of one context, each made when it is first drawn with. */
export class GlPrograms {
  private readonly programs = new Map<string, { readonly program: WebGLProgram; readonly places: Map<string, WebGLUniformLocation | null> }>();

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Fills the framebuffer bound, `width` by `height`. */
  draw(name: ShaderName, bend: Bend, uniforms: Uniforms, width: number, height: number): void {
    const { gl } = this;
    const { program, places } = this.program(name, bend);
    gl.useProgram(program);
    let unit = 0;
    for (const [key, value] of Object.entries(uniforms)) {
      if (!places.has(key)) places.set(key, gl.getUniformLocation(program, key));
      const place = places.get(key) ?? null;
      if (typeof value === 'number') gl.uniform1i(place, value);
      else if (isNumbers(value)) {
        if (value.length === 3) gl.uniform3iv(place, value);
        else gl.uniform4iv(place, value);
      } else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(place, unit);
        unit++;
      }
    }
    gl.viewport(0, 0, width, height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private program(name: ShaderName, bend: Bend): { readonly program: WebGLProgram; readonly places: Map<string, WebGLUniformLocation | null> } {
    const key = `${name} ${bend}`;
    const known = this.programs.get(key);
    if (known) return known;
    const { gl } = this;
    const program = gl.createProgram();
    const vertex = compiled(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compiled(gl, gl.FRAGMENT_SHADER, fragmentShader(name, bend));
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`The shader ${key} was refused: ${gl.getShaderInfoLog(fragment) ?? gl.getProgramInfoLog(program) ?? ''}`);
    }
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    const made = { program, places: new Map<string, WebGLUniformLocation | null>() };
    this.programs.set(key, made);
    return made;
  }
}

function isNumbers(value: readonly number[] | WebGLTexture): value is readonly number[] {
  return Array.isArray(value);
}
