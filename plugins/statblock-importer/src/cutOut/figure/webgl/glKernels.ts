import { nextTask } from '../../../scan/ocr/gunzipBase64';
import type { FigureModel } from '../network/figureModel';
import { ContextLost, type Bend, type Kernels, type Look, type Tensor, type Windows } from '../network/kernels';
import { GlPrograms, type ArrayTex, type Uniforms } from './glProgram';
import { GlTextures, WIDEST, type Sheet } from './glTextures';
import type { ShaderName } from './shaders';

/** The network's operations on the graphics card. */

const DEPTH = 32;

export interface GlOptions {
  /** Also a context the browser draws with the processor: slower than `wasm/`, and all a test may have. */
  readonly software?: boolean;
  /**
   * Numbers of sixteen bits though the card draws to thirty-two: half the memory, and the mask as good. But a close
   * choice between two readings may then go another way than on the processor, whose masks are else the same.
   */
  readonly half?: boolean;
}

const arr = (texture: WebGLTexture): ArrayTex => ({ array: texture });

/** Decodes an IEEE-754 binary16 word into a JS number, for `EXT_color_buffer_half_float`-only readback (e.g. iOS WKWebView). */
export function halfToFloat(bits: number): number {
  const sign = (bits & 0x8000) !== 0 ? -1 : 1;
  const exp = (bits >> 10) & 0x1f;
  const frac = bits & 0x03ff;
  if (exp === 0) return sign * 2 ** -14 * (frac / 1024);
  if (exp === 31) return frac === 0 ? sign * Infinity : NaN;
  return sign * 2 ** (exp - 15) * (1 + frac / 1024);
}

/** `null` where there is no graphics card to use, or one that cannot hold the network's numbers. */
export function createGlKernels(model: FigureModel, { software = false, half = false }: GlOptions = {}): Kernels | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: !software, powerPreference: 'high-performance' });
  if (!gl) return null;
  const release = (): void => gl.getExtension('WEBGL_lose_context')?.loseContext();
  const full = gl.getExtension('EXT_color_buffer_float') !== null;
  const hasHalf = full || gl.getExtension('EXT_color_buffer_half_float') !== null;
  if (!hasHalf || Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) < WIDEST || Number(gl.getParameter(gl.MAX_DRAW_BUFFERS)) < 4 || Number(gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)) < 4) {
    release();
    return null;
  }
  const useHalf = half || !full;
  const readHalf = useHalf && !full;
  const textures = new GlTextures(gl, model, useHalf);
  const programs = new GlPrograms(gl);
  const sheets = new WeakMap<Tensor, Sheet>();
  // One framebuffer per attachment count with `drawBuffers` configured once: prevents feedback loops and redundant state changes.
  const fb1 = gl.createFramebuffer();
  const fb4 = gl.createFramebuffer();
  if (!fb1 || !fb4) {
    release();
    return null;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb1);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb4);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2, gl.COLOR_ATTACHMENT3]);
  const framebuffers: Record<1 | 4, WebGLFramebuffer | null> = { 1: fb1, 4: fb4 };
  let activeDepth: 1 | 4 = 4;

  const freePbos: { readonly buffer: WebGLBuffer; bytes: number }[] = [];
  const allPbos: WebGLBuffer[] = [];

  // Kick off parallel compilation of all encoder/decoder shaders immediately so ANGLE compiles across CPU threads.
  programs.warm([
    ['project', 'none', 4], ['project', 'gelu', 4], ['project', 'relu', 4], ['project', 'none', 1],
    ['convolve', 'none', 4], ['convolve', 'gelu', 4], ['filter', 'none', 4], ['filter', 'gelu', 4],
    ['normStats', 'none', 1], ['normalise', 'none', 4], ['normalise', 'gelu', 4],
    ['sum', 'none', 4], ['sum', 'gelu', 4], ['unfold', 'none', 4], ['unfold', 'gelu', 4],
    ['windowAttend', 'none', 4], ['scores', 'none', 4], ['mix', 'none', 4], ['mixRows', 'none', 1], ['mixRows', 'none', 4], ['gather', 'none', 4], ['match', 'none', 1],
  ]);
  gl.flush();

  const own = (tensor: Tensor): Sheet => {
    const sheet = sheets.get(tensor);
    if (!sheet) throw new Error('These numbers were freed, or belong to other kernels.');
    return sheet;
  };
  const make = (width: number, height: number, channels: number): Sheet => {
    const sheet = textures.take(width, height, channels);
    sheets.set(sheet, sheet);
    return sheet;
  };
  const bindTarget = ({ texture, depth }: Sheet): void => {
    if (activeDepth !== depth) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[depth]);
      activeDepth = depth;
    }
    for (let s = 0; s < depth; s++) gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + s, texture, 0, s);
  };
  const draw = (name: ShaderName, bend: Bend, out: Sheet, uniforms: Uniforms): Sheet => {
    if (gl.isContextLost()) throw new ContextLost();
    bindTarget(out);
    programs.draw(name, bend, out.depth, { size: out.size, outGroups: out.groups, ...uniforms }, out.sheetWidth, out.sheetHeight);
    return out;
  };
  const whole = (x: Tensor): Uniforms => {
    const sheet = own(x);
    return { x: arr(sheet.texture), xSize: sheet.size, inGroups: sheet.groups, layers: x.channels / 4 };
  };
  const drop = (...used: readonly Sheet[]): void => used.forEach((sheet) => textures.give(sheet));

  /** Mixes row by row and then the rows (`mixRows`). */
  const mixedByRows = (scores: Sheet, keys: Sheet, out: Sheet, heads: number, uniforms: Uniforms): Sheet => {
    const part = (index: number, channels: number): Sheet => draw('mixRows', 'none', make(out.width, keys.height, channels), { ...uniforms, part: index, scores: arr(scores.texture), scoreSize: scores.size, keys: arr(keys.texture), keySize: keys.size });
    const [tops, totals, sums] = [part(0, heads), part(1, heads), part(2, out.channels)];
    draw('gather', 'none', out, { tops: arr(tops.texture), totals: arr(totals.texture), headSize: tops.size, x: arr(sums.texture), xSize: sums.size, depth: out.channels / 4 / heads });
    drop(tops, totals, sums);
    return out;
  };

  let pendingFence: Promise<void> | null = null;
  const finished = (): Promise<void> => {
    // Coalesce concurrent `read` calls queued in the same turn (e.g., masks + fineMask + judged) into a single GPU fence.
    if (pendingFence) return pendingFence;
    pendingFence = Promise.resolve().then(async () => {
      pendingFence = null;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      for (let polls = 0; ; polls++) {
        if (!sync || gl.isContextLost()) throw new ContextLost();
        const state = gl.clientWaitSync(sync, polls === 0 ? gl.SYNC_FLUSH_COMMANDS_BIT : 0, 0);
        if (state === gl.WAIT_FAILED) throw new ContextLost();
        if (state !== gl.TIMEOUT_EXPIRED) break;
        if (polls < 2 || typeof self === 'undefined') await nextTask();
        else await new Promise<void>((resolve) => self.setTimeout(resolve, 1));
      }
      gl.deleteSync(sync);
    });
    return pendingFence;
  };

  const readSlice = async (texture: WebGLTexture, slice: number, sheetWidth: number, sheetHeight: number): Promise<Float32Array> => {
    const count = sheetWidth * sheetHeight * 4;
    const bytes = count * (readHalf ? 2 : 4);
    let slot = freePbos.pop();
    if (!slot) {
      const buffer = gl.createBuffer();
      if (!buffer) throw new ContextLost();
      allPbos.push(buffer);
      slot = { buffer, bytes: 0 };
    }
    if (activeDepth !== 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb1);
      activeDepth = 1;
    }
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, texture, 0, slice);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
    if (bytes > slot.bytes) {
      gl.bufferData(gl.PIXEL_PACK_BUFFER, bytes, gl.STREAM_READ);
      slot.bytes = bytes;
    }
    gl.readPixels(0, 0, sheetWidth, sheetHeight, gl.RGBA, readHalf ? gl.HALF_FLOAT : gl.FLOAT, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    try {
      await finished();
      if (readHalf) {
        const raw = new Uint16Array(count);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, raw);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        const texels = new Float32Array(count);
        for (let i = 0; i < count; i++) texels[i] = halfToFloat(raw[i]!);
        return texels;
      }
      const texels = new Float32Array(count);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, slot.buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, texels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return texels;
    } finally {
      freePbos.push(slot);
    }
  };

  return {
    kind: 'webgl2',
    input(numbers, width, height, channels): Tensor {
      const x = make(width, height, channels);
      textures.fill(x, numbers);
      return x;
    },
    project: (x, layer, bend = 'none') => draw('project', bend, make(x.width, x.height, model.matrix(layer).rows), { ...whole(x), ...textures.packedLayer(layer) }),
    convolve: (x, layer, step, bend = 'none') => draw('convolve', bend, make(x.width / step, x.height / step, model.matrix(layer).rows), { ...whole(x), ...textures.packedLayer(layer), stride: step }),
    filter: (x, layer, step, bend = 'none') => draw('filter', bend, make(x.width / step, x.height / step, x.channels), { ...whole(x), ...textures.filterLayer(layer), stride: step }),
    normalise(x, layer, bend = 'none', filled = x): Tensor {
      const stats = draw('normStats', 'none', make(x.width, x.height, 4), whole(x));
      const out = draw('normalise', bend, make(filled.width, filled.height, x.channels), { ...whole(x), stats: arr(stats.texture), stretch: textures.vector(`${layer}.weight`), shift: textures.vector(`${layer}.bias`) });
      drop(stats);
      return out;
    },
    sum: (a, b, bend = 'none') => draw('sum', bend, make(a.width, a.height, a.channels), { x: arr(own(a).texture), y: arr(own(b).texture) }),
    attendInWindows(x, { heads, size, width, height, bias }: Windows): Tensor {
      const { texture, size: xSize } = own(x);
      return draw('windowAttend', 'none', make(width, height, heads * DEPTH), { keys: arr(texture), keySize: xSize, window: size, raise: textures.table(bias, heads) });
    },
    attend(queries, keys, values, heads): Tensor {
      const [asking, asked, mixed] = [own(queries), own(keys), own(values)];
      const count = keys.width * keys.height;
      const uniforms = { count, depth: queries.channels / 4 / heads };
      const scores = draw('scores', 'none', make(queries.width, queries.height, heads * Math.ceil(count / 4) * 4), { ...uniforms, queries: arr(asking.texture), querySize: asking.size, keys: arr(asked.texture), keySize: asked.size });
      const out = make(queries.width, queries.height, values.channels);
      if (queries.height === 1 && keys.height > 1 && keys.width % 4 === 0) mixedByRows(scores, mixed, out, heads, uniforms);
      else draw('mix', 'none', out, { ...uniforms, keys: arr(mixed.texture), keySize: mixed.size, scores: arr(scores.texture), scoreSize: scores.size });
      drop(scores);
      return out;
    },
    unfold: (x, bend = 'none') => draw('unfold', bend, make(x.width * 2, x.height * 2, x.channels / 4), whole(x)),
    match(x, looks: readonly Look[]): Tensor {
      const [first] = looks;
      if (!first) throw new Error('Nothing to match with.');
      const look = (index: number): ArrayTex => arr(own((looks[index] ?? first).vectors).texture);
      return draw('match', 'none', make(x.width, x.height, 4), {
        ...whole(x), rows: [0, 1, 2, 3].map((index) => looks[index]?.row ?? -1), lookSize: own(first.vectors).size,
        look0: look(0), look1: look(1), look2: look(2), look3: look(3),
      });
    },
    async read(x): Promise<Float32Array> {
      const { width, height, channels, size, depth, sheetWidth, sheetHeight, texture } = own(x);
      const slices: Float32Array[] = [];
      for (let s = 0; s < depth; s++) slices.push(await readSlice(texture, s, sheetWidth, sheetHeight));
      if (gl.isContextLost()) throw new ContextLost();
      const problem = gl.getError();
      if (problem === gl.OUT_OF_MEMORY) throw new ContextLost();
      let total = 0;
      for (const texels of slices) for (let i = 0; i < texels.length; i++) total += texels[i]!;
      if (problem !== gl.NO_ERROR || !Number.isFinite(total)) throw new Error(`The graphics card gave no numbers (${problem}).`);
      if (channels === 4 && depth === 1) return slices[0]!;
      const numbers = new Float32Array(width * height * channels);
      const across = size[2];
      for (let layer = 0; layer < channels / 4; layer++) {
        const g = (layer / depth) | 0;
        const texels = slices[layer - g * depth]!;
        const corner = (Math.floor(g / across) * height * sheetWidth + (g % across) * width) * 4;
        for (let y = 0; y < height; y++) for (let column = 0; column < width; column++) {
          const dst = (y * width + column) * channels + layer * 4;
          const src = corner + (y * sheetWidth + column) * 4;
          numbers[dst] = texels[src]!;
          numbers[dst + 1] = texels[src + 1]!;
          numbers[dst + 2] = texels[src + 2]!;
          numbers[dst + 3] = texels[src + 3]!;
        }
      }
      return numbers;
    },
    free(...tensors): void {
      for (const tensor of tensors) {
        textures.give(own(tensor));
        sheets.delete(tensor);
      }
    },
    /** The card works beside this thread; what it has been told so far may start. */
    pause(): Promise<void> {
      gl.flush();
      return Promise.resolve();
    },
    warmWeights(): void {
      textures.warmWeights();
      gl.flush();
    },
    rest: (): void => textures.dropSpare(),
    dispose(): void {
      for (const buffer of allPbos) gl.deleteBuffer(buffer);
      release();
    },
  };
}
