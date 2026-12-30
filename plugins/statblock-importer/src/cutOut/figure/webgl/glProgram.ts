import { ContextLost, type Bend } from '../network/kernels';
import { fragmentShader, VERTEX, type ShaderName } from './shaders';

/** A texture bound either as `TEXTURE_2D` (weights/tables) or `TEXTURE_2D_ARRAY` (tensor sheets). */
export interface ArrayTex {
  readonly array: WebGLTexture;
}

/** What a shader is given: integers (1, 3 or 4), 2D textures, or 2D-array textures. */
export type Uniforms = Readonly<Record<string, number | readonly number[] | WebGLTexture | ArrayTex>>;

interface CompiledProgram {
  readonly program: WebGLProgram;
  readonly fragment: WebGLShader;
  readonly places: Map<string, WebGLUniformLocation | null>;
  checked: boolean;
}

function compiled(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new ContextLost();
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

/** The shaders of one context: supports parallel pre-compilation via `warm` and deferred link checks until first draw. */
export class GlPrograms {
  private readonly programs = new Map<string, CompiledProgram>();
  private readonly vertex: WebGLShader;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.vertex = compiled(gl, gl.VERTEX_SHADER, VERTEX);
  }

  /** Submits compile+link for all given `(name, bend, depth)` programs without stalling for link status so ANGLE compiles in parallel. */
  warm(specs: readonly (readonly [ShaderName, Bend, number])[]): void {
    for (const [name, bend, depth] of specs) this.start(name, bend, depth);
  }

  /** Fills the framebuffer bound, `width` by `height`. */
  draw(name: ShaderName, bend: Bend, depth: number, uniforms: Uniforms, width: number, height: number): void {
    const { gl } = this;
    const entry = this.ready(name, bend, depth);
    const { program, places } = entry;
    gl.useProgram(program);
    let unit = 0;
    for (const [key, value] of Object.entries(uniforms)) {
      if (!places.has(key)) places.set(key, gl.getUniformLocation(program, key));
      const place = places.get(key) ?? null;
      if (typeof value === 'number') gl.uniform1i(place, value);
      else if (Array.isArray(value)) {
        if (value.length === 3) gl.uniform3iv(place, value);
        else gl.uniform4iv(place, value);
      } else if (isArrayTex(value)) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, value.array);
        gl.uniform1i(place, unit);
        unit++;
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

  private start(name: ShaderName, bend: Bend, depth: number): CompiledProgram {
    const key = `${name} ${bend} ${depth}`;
    const known = this.programs.get(key);
    if (known) return known;
    const { gl } = this;
    const program = gl.createProgram();
    if (!program) throw new ContextLost();
    const fragment = compiled(gl, gl.FRAGMENT_SHADER, fragmentShader(name, bend, depth));
    gl.attachShader(program, this.vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    const made: CompiledProgram = { program, fragment, places: new Map(), checked: false };
    this.programs.set(key, made);
    return made;
  }

  private ready(name: ShaderName, bend: Bend, depth: number): CompiledProgram {
    const entry = this.start(name, bend, depth);
    if (!entry.checked) {
      const { gl } = this;
      if (!gl.getProgramParameter(entry.program, gl.LINK_STATUS) && !gl.isContextLost()) {
        throw new Error(`The shader ${name} ${bend} ${depth} was refused: ${gl.getShaderInfoLog(entry.fragment) ?? gl.getProgramInfoLog(entry.program) ?? ''}`);
      }
      gl.deleteShader(entry.fragment);
      entry.checked = true;
    }
    return entry;
  }
}

function isArrayTex(value: unknown): value is ArrayTex {
  return typeof value === 'object' && value !== null && 'array' in value;
}
