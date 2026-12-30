import type { FigureModel } from '../network/figureModel';
import { ContextLost, type Bend, type Kernels, type Look, type Tensor, type Windows } from '../network/kernels';
import { GlPrograms, type Uniforms } from './glProgram';
import { GlTextures, WIDEST, type Sheet } from './glTextures';
import type { ShaderName } from './shaders';

/** The network's operations on the graphics card. */

/** A turn of this thread's other work. Timers would not do: nested ones wait four milliseconds, a fifth of an answer. */
function turn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (): void => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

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

/** `null` where there is no graphics card to use, or one that cannot hold the network's numbers. */
export function createGlKernels(model: FigureModel, { software = false, half = false }: GlOptions = {}): Kernels | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(1, 1);
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: !software, powerPreference: 'high-performance' });
  if (!gl) return null;
  const release = (): void => gl.getExtension('WEBGL_lose_context')?.loseContext();
  const full = gl.getExtension('EXT_color_buffer_float') !== null;
  if (!(full || gl.getExtension('EXT_color_buffer_half_float')) || Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) < WIDEST) {
    release();
    return null;
  }
  const textures = new GlTextures(gl, model, half || !full);
  const programs = new GlPrograms(gl);
  const sheets = new WeakMap<Tensor, Sheet>();
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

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
  const target = ({ texture }: Sheet): void => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const draw = (name: ShaderName, bend: Bend, out: Sheet, uniforms: Uniforms): Sheet => {
    if (gl.isContextLost()) throw new ContextLost();
    target(out);
    programs.draw(name, bend, { size: out.size, ...uniforms }, out.sheetWidth, out.sheetHeight);
    return out;
  };
  const whole = (x: Tensor): Uniforms => ({ x: own(x).texture, xSize: own(x).size, layers: x.channels / 4 });

  const drop = (...used: readonly Sheet[]): void => used.forEach((sheet) => textures.give(sheet));

  /** Mixes row by row and then the rows (`MIX_ROWS`). */
  const mixedByRows = (scores: Sheet, keys: Sheet, out: Sheet, heads: number, uniforms: Uniforms): Sheet => {
    const part = (index: number, channels: number): Sheet => draw('mixRows', 'none', make(out.width, keys.height, channels), { ...uniforms, part: index, scores: scores.texture, scoreSize: scores.size, keys: keys.texture, keySize: keys.size });
    const [tops, totals, sums] = [part(0, heads), part(1, heads), part(2, out.channels)];
    draw('gather', 'none', out, { tops: tops.texture, totals: totals.texture, headSize: tops.size, x: sums.texture, xSize: sums.size, depth: out.channels / 4 / heads });
    drop(tops, totals, sums);
    return out;
  };

  const finished = async (): Promise<void> => {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (;;) {
      if (!sync || gl.isContextLost()) throw new ContextLost();
      const state = gl.clientWaitSync(sync, 0, 0);
      if (state === gl.WAIT_FAILED) throw new ContextLost();
      if (state !== gl.TIMEOUT_EXPIRED) break;
      await turn();
    }
    gl.deleteSync(sync);
  };

  return {
    kind: 'webgl2',
    input(numbers, width, height, channels): Tensor {
      const x = make(width, height, channels);
      textures.fill(x, numbers);
      return x;
    },
    project: (x, layer, bend = 'none') => draw('project', bend, make(x.width, x.height, model.matrix(layer).rows), { ...whole(x), ...textures.layer(layer) }),
    convolve: (x, layer, step, bend = 'none') => draw('convolve', bend, make(x.width / step, x.height / step, model.matrix(layer).rows), { ...whole(x), ...textures.layer(layer), stride: step }),
    filter: (x, layer, step, bend = 'none') => draw('filter', bend, make(x.width / step, x.height / step, x.channels), { ...whole(x), ...textures.layer(layer), stride: step }),
    normalise: (x, layer, bend = 'none', filled = x) => draw('normalise', bend, make(filled.width, filled.height, x.channels), { ...whole(x), stretch: textures.vector(`${layer}.weight`), shift: textures.vector(`${layer}.bias`) }),
    sum: (a, b, bend = 'none') => draw('sum', bend, make(a.width, a.height, a.channels), { x: own(a).texture, y: own(b).texture }),
    attendInWindows(x, { heads, size, width, height, bias }: Windows): Tensor {
      const { texture, size: xSize } = own(x);
      const uniforms = { keys: texture, keySize: xSize, count: size * size, depth: DEPTH / 4, window: size };
      const scores = draw('windowScores', 'none', make(width, height, heads * Math.ceil(uniforms.count / 4) * 4), { ...uniforms, queries: texture, querySize: xSize, raise: textures.table(bias, heads) });
      const out = draw('windowMix', 'none', make(width, height, heads * DEPTH), { ...uniforms, scores: scores.texture, scoreSize: scores.size });
      drop(scores);
      return out;
    },
    attend(queries, keys, values, heads): Tensor {
      const [asking, asked, mixed] = [own(queries), own(keys), own(values)];
      const count = keys.width * keys.height;
      const uniforms = { count, depth: queries.channels / 4 / heads };
      const scores = draw('scores', 'none', make(queries.width, queries.height, heads * Math.ceil(count / 4) * 4), { ...uniforms, queries: asking.texture, querySize: asking.size, keys: asked.texture, keySize: asked.size });
      const out = make(queries.width, queries.height, values.channels);
      if (queries.height === 1 && keys.height > 1 && keys.width % 4 === 0) mixedByRows(scores, mixed, out, heads, uniforms);
      else draw('mix', 'none', out, { ...uniforms, keys: mixed.texture, keySize: mixed.size, scores: scores.texture, scoreSize: scores.size });
      drop(scores);
      return out;
    },
    unfold: (x, bend = 'none') => draw('unfold', bend, make(x.width * 2, x.height * 2, x.channels / 4), whole(x)),
    match(x, looks: readonly Look[]): Tensor {
      const [first] = looks;
      if (!first) throw new Error('Nothing to match with.');
      const look = (index: number): WebGLTexture => own((looks[index] ?? first).vectors).texture;
      return draw('match', 'none', make(x.width, x.height, 4), {
        ...whole(x), rows: [0, 1, 2, 3].map((index) => looks[index]?.row ?? -1), lookSize: own(first.vectors).size,
        look0: look(0), look1: look(1), look2: look(2), look3: look(3),
      });
    },
    async read(x): Promise<Float32Array> {
      const { width, height, channels, size, sheetWidth, sheetHeight, ...sheet } = own(x);
      const buffer = gl.createBuffer();
      target({ width, height, channels, size, sheetWidth, sheetHeight, ...sheet });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, sheetWidth * sheetHeight * 16, gl.STREAM_READ);
      gl.readPixels(0, 0, sheetWidth, sheetHeight, gl.RGBA, gl.FLOAT, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      await finished();
      const texels = new Float32Array(sheetWidth * sheetHeight * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, texels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.deleteBuffer(buffer);
      if (gl.isContextLost()) throw new ContextLost();
      const problem = gl.getError();
      let total = 0;
      for (const number of texels) total += number;
      if (problem !== gl.NO_ERROR || !Number.isFinite(total)) throw new Error(`The graphics card gave no numbers (${problem}).`);
      if (channels === 4) return texels;
      const numbers = new Float32Array(width * height * channels);
      for (let layer = 0; layer < channels / 4; layer++) {
        const corner = (Math.floor(layer / size[2]) * height * sheetWidth + (layer % size[2]) * width) * 4;
        for (let y = 0; y < height; y++) for (let column = 0; column < width; column++) for (let lane = 0; lane < 4; lane++) {
          numbers[(y * width + column) * channels + layer * 4 + lane] = texels[corner + (y * sheetWidth + column) * 4 + lane] ?? 0;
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
    rest: (): void => textures.dropSpare(),
    dispose: release,
  };
}
