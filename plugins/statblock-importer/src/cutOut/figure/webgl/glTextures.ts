import type { FigureModel } from '../network/figureModel';
import type { Tensor } from '../network/kernels';

/** Numbers in a texture: `size` is the picture's width and height and how many layers lie in a row (`shaders.ts`). */
export interface Sheet extends Tensor {
  readonly texture: WebGLTexture;
  readonly size: readonly [width: number, height: number, across: number];
  readonly sheetWidth: number;
  readonly sheetHeight: number;
}

/** The widest texture used; a context that has less is not used. */
export const WIDEST = 4096;

/** How the layers of a picture are laid out: as near to a square as they fit. */
export function tiled(width: number, height: number, channels: number): Pick<Sheet, 'size' | 'sheetWidth' | 'sheetHeight'> {
  const layers = channels / 4;
  const across = Math.max(1, Math.min(layers, Math.floor(WIDEST / width), Math.ceil(Math.sqrt((layers * height) / width))));
  return { size: [width, height, across], sheetWidth: width * across, sheetHeight: height * Math.ceil(layers / across) };
}

/** Maximum GPU bytes held in the spare texture pool between draws; avoids unbounded growth when prompt shapes vary. */
const MAX_SPARE_BYTES = 24 * 1024 * 1024;

/** The textures of one context: the network's numbers, used again for the same size, and its weights, kept. */
export class GlTextures {
  private readonly spare = new Map<string, WebGLTexture[]>();
  private spareBytes = 0;
  private readonly weights = new Map<string, WebGLTexture>();

  /** `half`: numbers of sixteen bits, which every card can draw to, in place of thirty-two. */
  constructor(private readonly gl: WebGL2RenderingContext, private readonly model: FigureModel, private readonly half: boolean) {}

  take(width: number, height: number, channels: number): Sheet {
    const { gl } = this;
    const layout = tiled(width, height, channels);
    const key = `${layout.sheetWidth} ${layout.sheetHeight}`;
    const pooled = this.spare.get(key)?.pop();
    if (pooled) {
      this.spareBytes -= this.sheetBytes(layout.sheetWidth, layout.sheetHeight);
      return { width, height, channels, texture: pooled, ...layout };
    }
    const texture = this.texture(this.half ? gl.RGBA16F : gl.RGBA32F, layout.sheetWidth, layout.sheetHeight, gl.RGBA, this.half ? gl.HALF_FLOAT : gl.FLOAT, null);
    return { width, height, channels, texture, ...layout };
  }

  give({ sheetWidth, sheetHeight, texture }: Sheet): void {
    const bytes = this.sheetBytes(sheetWidth, sheetHeight);
    if (this.spareBytes + bytes > MAX_SPARE_BYTES) {
      this.gl.deleteTexture(texture);
      return;
    }
    const key = `${sheetWidth} ${sheetHeight}`;
    const list = this.spare.get(key);
    if (list) list.push(texture);
    else this.spare.set(key, [texture]);
    this.spareBytes += bytes;
  }

  /** Frees the memory of textures nothing uses now. */
  dropSpare(): void {
    for (const texture of [...this.spare.values()].flat()) this.gl.deleteTexture(texture);
    this.spare.clear();
    this.spareBytes = 0;
  }

  private sheetBytes(width: number, height: number): number {
    return width * height * (this.half ? 8 : 16);
  }

  fill({ texture, width, height, channels, size, sheetWidth, sheetHeight }: Sheet, numbers: Float32Array): void {
    const { gl } = this;
    const sheet = new Float32Array(sheetWidth * sheetHeight * 4);
    for (let layer = 0; layer < channels / 4; layer++) {
      const corner = (Math.floor(layer / size[2]) * height * sheetWidth + (layer % size[2]) * width) * 4;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const from = (y * width + x) * channels + layer * 4;
        const to = corner + (y * sheetWidth + x) * 4;
        for (let lane = 0; lane < 4; lane++) sheet[to + lane] = numbers[from + lane] ?? 0;
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sheetWidth, sheetHeight, gl.RGBA, gl.FLOAT, sheet);
  }

  /** A column for each input, a row for each four outputs. */
  layer(name: string): { readonly weights: WebGLTexture; readonly lift: WebGLTexture } {
    const { gl, model } = this;
    const weights = this.kept(`${name} weights`, () => {
      const { rows, columns, steps } = model.matrix(name);
      const cells = new Int8Array(rows * columns);
      for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) cells[((row >> 2) * columns + column) * 4 + (row & 3)] = steps[row * columns + column] ?? 0;
      return this.texture(gl.RGBA8I, columns, rows / 4, gl.RGBA_INTEGER, gl.BYTE, cells);
    });
    const lift = this.kept(`${name} lift`, () => {
      const { rows, scale, bias } = model.matrix(name);
      const both = new Float32Array(rows * 2);
      both.set(scale);
      both.set(bias, rows);
      return this.texture(gl.RGBA32F, rows / 4, 2, gl.RGBA, gl.FLOAT, both);
    });
    return { weights, lift };
  }

  vector(name: string): WebGLTexture {
    const { gl } = this;
    return this.kept(name, () => {
      const vector = this.model.vector(name);
      return this.texture(gl.RGBA32F, vector.length / 4, 1, gl.RGBA, gl.FLOAT, vector);
    });
  }

  /** A vector of `rows` rows, one number to a texel. */
  table(name: string, rows: number): WebGLTexture {
    const { gl } = this;
    return this.kept(name, () => {
      const vector = this.model.vector(name);
      return this.texture(gl.R32F, vector.length / rows, rows, gl.RED, gl.FLOAT, vector);
    });
  }

  private kept(key: string, make: () => WebGLTexture): WebGLTexture {
    const known = this.weights.get(key);
    if (known) return known;
    const made = make();
    this.weights.set(key, made);
    return made;
  }

  private texture(internal: number, width: number, height: number, format: number, type: number, numbers: ArrayBufferView | null): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, numbers);
    return texture;
  }
}
