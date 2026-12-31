import { glSpareBytes } from '../deviceBudget';
import type { FigureModel } from '../network/figureModel';
import { ContextLost, type Tensor } from '../network/kernels';

/** Numbers in a `TEXTURE_2D_ARRAY`: `depth` slices (1 or 4), each tiling `groups = layers / depth` tiles of `width × height`. */
export interface Sheet extends Tensor {
  readonly texture: WebGLTexture;
  readonly size: readonly [width: number, height: number, across: number, depth: number];
  readonly groups: number;
  readonly depth: 1 | 4;
  readonly sheetWidth: number;
  readonly sheetHeight: number;
}

/** The widest texture used; a context that has less is not used. */
export const WIDEST = 4096;

interface SpareEntry {
  readonly key: string;
  readonly texture: WebGLTexture;
  readonly bytes: number;
}

/** How the `groups` tiles of each slice are laid out: as near to a square as they fit. */
export function tiled(width: number, height: number, groups: number, depth: 1 | 4): Pick<Sheet, 'size' | 'groups' | 'depth' | 'sheetWidth' | 'sheetHeight'> {
  const across = Math.max(1, Math.min(groups, Math.floor(WIDEST / width), Math.ceil(Math.sqrt((groups * height) / width))));
  return { size: [width, height, across, depth], groups, depth, sheetWidth: width * across, sheetHeight: height * Math.ceil(groups / across) };
}

/** The textures of one context: the network's numbers (`TEXTURE_2D_ARRAY`), LRU-reused when spare, and its weights (`TEXTURE_2D`), kept. */
export class GlTextures {
  private readonly spare = new Map<string, SpareEntry[]>();
  private readonly lru = new Set<SpareEntry>();
  private spareBytes = 0;
  private readonly weights = new Map<string, WebGLTexture>();

  /** `half`: numbers of sixteen bits, which every card can draw to, in place of thirty-two. */
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly model: FigureModel,
    private readonly half: boolean,
    private readonly maxSpareBytes = glSpareBytes(),
  ) {}

  take(width: number, height: number, channels: number): Sheet {
    const { gl } = this;
    const layers = channels / 4;
    const depth: 1 | 4 = layers % 4 === 0 ? 4 : 1;
    const layout = tiled(width, height, layers / depth, depth);
    const key = `${layout.sheetWidth} ${layout.sheetHeight} ${depth}`;
    const bucket = this.spare.get(key);
    const pooled = bucket?.pop();
    if (pooled) {
      if (bucket!.length === 0) this.spare.delete(key);
      this.lru.delete(pooled);
      this.spareBytes -= pooled.bytes;
      return { width, height, channels, texture: pooled.texture, ...layout };
    }
    const texture = this.arrayTexture(this.half ? gl.RGBA16F : gl.RGBA32F, layout.sheetWidth, layout.sheetHeight, depth, gl.RGBA, this.half ? gl.HALF_FLOAT : gl.FLOAT);
    return { width, height, channels, texture, ...layout };
  }

  give({ sheetWidth, sheetHeight, depth, texture }: Sheet): void {
    const bytes = this.sheetBytes(sheetWidth, sheetHeight, depth);
    if (bytes > this.maxSpareBytes) {
      this.gl.deleteTexture(texture);
      return;
    }
    while (this.spareBytes + bytes > this.maxSpareBytes) {
      const oldest = this.lru.values().next().value;
      if (!oldest) break;
      this.evict(oldest);
    }
    const key = `${sheetWidth} ${sheetHeight} ${depth}`;
    const entry: SpareEntry = { key, texture, bytes };
    const list = this.spare.get(key);
    if (list) list.push(entry);
    else this.spare.set(key, [entry]);
    this.lru.add(entry);
    this.spareBytes += bytes;
  }

  /** Frees the memory of textures nothing uses now. */
  dropSpare(): void {
    for (const entry of this.lru) this.gl.deleteTexture(entry.texture);
    this.lru.clear();
    this.spare.clear();
    this.spareBytes = 0;
  }

  fill({ texture, width, height, channels, size, depth, sheetWidth, sheetHeight }: Sheet, numbers: Float32Array): void {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    if (channels === 4 && depth === 1 && sheetWidth === width && sheetHeight === height) {
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, width, height, 1, gl.RGBA, gl.FLOAT, numbers);
      return;
    }
    const sliceFloats = sheetWidth * sheetHeight * 4;
    const sheet = new Float32Array(sliceFloats * depth);
    const across = size[2];
    const layers = channels / 4;
    for (let layer = 0; layer < layers; layer++) {
      const g = (layer / depth) | 0;
      const s = layer - g * depth;
      const corner = s * sliceFloats + (Math.floor(g / across) * height * sheetWidth + (g % across) * width) * 4;
      const layerOff = layer * 4;
      for (let y = 0; y < height; y++) {
        const rowSrc = y * width * channels + layerOff;
        const rowDst = corner + y * sheetWidth * 4;
        for (let x = 0; x < width; x++) {
          const from = rowSrc + x * channels;
          const to = rowDst + x * 4;
          sheet[to] = numbers[from]!;
          sheet[to + 1] = numbers[from + 1]!;
          sheet[to + 2] = numbers[from + 2]!;
          sheet[to + 3] = numbers[from + 3]!;
        }
      }
    }
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, 0, sheetWidth, sheetHeight, depth, gl.RGBA, gl.FLOAT, sheet);
  }

  /** Packed 4x4 signed int8 weights in `RGBA32I` (4x fewer fetches), with `scale` and `bias` in `lift`. */
  packedLayer(name: string): { readonly weights: WebGLTexture; readonly lift: WebGLTexture } {
    const { gl, model } = this;
    const weights = this.kept(`${name} pweights`, () => {
      const { rows, columns, steps } = model.matrix(name);
      const outLayers = rows / 4;
      const inLayers = columns / 4;
      const bytes = new Int8Array(rows * columns);
      for (let ol = 0; ol < outLayers; ol++) {
        const r0 = ol * 4 * columns;
        const r1 = r0 + columns;
        const r2 = r1 + columns;
        const r3 = r2 + columns;
        const dstRow = ol * inLayers * 16;
        for (let il = 0; il < inLayers; il++) {
          const c = il * 4;
          const d = dstRow + il * 16;
          // 4 int32s: int k holds the 4 signed output weights for input lane k.
          bytes[d] = steps[r0 + c]!;
          bytes[d + 1] = steps[r1 + c]!;
          bytes[d + 2] = steps[r2 + c]!;
          bytes[d + 3] = steps[r3 + c]!;
          bytes[d + 4] = steps[r0 + c + 1]!;
          bytes[d + 5] = steps[r1 + c + 1]!;
          bytes[d + 6] = steps[r2 + c + 1]!;
          bytes[d + 7] = steps[r3 + c + 1]!;
          bytes[d + 8] = steps[r0 + c + 2]!;
          bytes[d + 9] = steps[r1 + c + 2]!;
          bytes[d + 10] = steps[r2 + c + 2]!;
          bytes[d + 11] = steps[r3 + c + 2]!;
          bytes[d + 12] = steps[r0 + c + 3]!;
          bytes[d + 13] = steps[r1 + c + 3]!;
          bytes[d + 14] = steps[r2 + c + 3]!;
          bytes[d + 15] = steps[r3 + c + 3]!;
        }
      }
      return this.texture2D(gl.RGBA32I, inLayers, outLayers, gl.RGBA_INTEGER, gl.INT, new Int32Array(bytes.buffer));
    });
    const lift = this.kept(`${name} plift`, () => {
      const { rows, scale, bias } = model.matrix(name);
      const both = new Float32Array(rows * 2);
      both.set(scale);
      both.set(bias, rows);
      return this.texture2D(gl.RGBA32F, rows / 4, 2, gl.RGBA, gl.FLOAT, both);
    });
    return { weights, lift };
  }

  /** Unpacked `RGBA8I` weights for depthwise 3x3 filters (9 columns). */
  filterLayer(name: string): { readonly weights: WebGLTexture; readonly lift: WebGLTexture } {
    const { gl, model } = this;
    const weights = this.kept(`${name} fweights`, () => {
      const { rows, columns, steps } = model.matrix(name);
      const cells = new Int8Array(rows * columns);
      for (let row = 0; row < rows; row++) {
        const dstBase = (row >> 2) * columns * 4 + (row & 3);
        const srcBase = row * columns;
        for (let column = 0; column < columns; column++) cells[dstBase + column * 4] = steps[srcBase + column]!;
      }
      return this.texture2D(gl.RGBA8I, columns, rows / 4, gl.RGBA_INTEGER, gl.BYTE, cells);
    });
    const lift = this.kept(`${name} flift`, () => {
      const { rows, scale, bias } = model.matrix(name);
      const both = new Float32Array(rows * 2);
      both.set(scale);
      both.set(bias, rows);
      return this.texture2D(gl.RGBA32F, rows / 4, 2, gl.RGBA, gl.FLOAT, both);
    });
    return { weights, lift };
  }

  vector(name: string): WebGLTexture {
    const { gl } = this;
    return this.kept(name, () => {
      const vector = this.model.vector(name);
      return this.texture2D(gl.RGBA32F, vector.length / 4, 1, gl.RGBA, gl.FLOAT, vector);
    });
  }

  /** Pre-packs and uploads all weight matrices during idle warm-up so the first painted cut pays no upload stall. */
  warmWeights(): void {
    const entries = this.model.entries;
    if (!entries) return;
    for (const { name, columns } of entries) {
      if (!columns || name === 'mask.0') continue;
      if (columns % 4 === 0) this.packedLayer(name);
      else this.filterLayer(name);
    }
  }

  /** A vector of `rows` rows, one number to a texel. */
  table(name: string, rows: number): WebGLTexture {
    const { gl } = this;
    return this.kept(name, () => {
      const vector = this.model.vector(name);
      return this.texture2D(gl.R32F, vector.length / rows, rows, gl.RED, gl.FLOAT, vector);
    });
  }

  private evict(entry: SpareEntry): void {
    this.lru.delete(entry);
    const bucket = this.spare.get(entry.key);
    if (bucket) {
      const idx = bucket.indexOf(entry);
      if (idx >= 0) bucket.splice(idx, 1);
      if (bucket.length === 0) this.spare.delete(entry.key);
    }
    this.spareBytes -= entry.bytes;
    this.gl.deleteTexture(entry.texture);
  }

  private sheetBytes(width: number, height: number, depth: number): number {
    return width * height * depth * (this.half ? 8 : 16);
  }

  private kept(key: string, make: () => WebGLTexture): WebGLTexture {
    const known = this.weights.get(key);
    if (known) return known;
    const made = make();
    this.weights.set(key, made);
    return made;
  }

  private arrayTexture(internal: number, width: number, height: number, depth: number, format: number, type: number): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    if (!texture) throw new ContextLost();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, side, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, side, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, internal, width, height, depth, 0, format, type, null);
    return texture;
  }

  private texture2D(internal: number, width: number, height: number, format: number, type: number, numbers: ArrayBufferView | null): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    if (!texture) throw new ContextLost();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, numbers);
    return texture;
  }
}
