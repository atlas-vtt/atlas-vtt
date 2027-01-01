import { describe, expect, it } from 'vitest';
import { viewAround } from '../../../src/cutOut/figure/figureView';
import { openFigureModel } from '../../../src/cutOut/figure/network/figureModel';
import { GRID } from '../../../src/cutOut/figure/network/imageEncoder';
import { createMaskDecoder } from '../../../src/cutOut/figure/network/maskDecoder';
import { createWasmKernels } from '../../../src/cutOut/figure/wasm/wasmKernels';
import { createGlKernels } from '../../../src/cutOut/figure/webgl/glKernels';
import { readFigureModel } from '../../../vite/figureModel.mts';
import { drawnScene, SCENE_FRAMED } from './drawnScene';

const model = openFigureModel(readFigureModel());
const scene = drawnScene();
const view = viewAround(scene, SCENE_FRAMED);

function hintsWithPoints(count: number) {
  return {
    points: Array.from({ length: count }, (_, i) => ({ x: 100 + ((i * 37) % 800), y: 100 + ((i * 53) % 800), figure: i % 2 === 0 })),
    box: view.framed,
    mask: null,
  };
}

/** Minimal WebGL2 stub that tracks live texture byte allocations across `texImage2D` and `deleteTexture`. */
function trackingGl() {
  let bytes = 0;
  let peakBytes = 0;
  let bound: { bytes: number } | null = null;
  const sizes = new Map<unknown, number>();
  const bytesPerTexel = (internalFormat: number): number => {
    if (internalFormat === 0x8814 || internalFormat === 0x8d82) return 16; // RGBA32F, RGBA32I
    if (internalFormat === 0x881a) return 8; // RGBA16F
    if (internalFormat === 0x822e) return 4; // R32F
    return 4; // RGBA8I
  };
  const gl: Record<string, unknown> = {
    NO_ERROR: 0,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    TEXTURE_2D: 0x0de1,
    TEXTURE_2D_ARRAY: 0x8c1a,
    TEXTURE0: 0x84c0,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    NEAREST: 0x2600,
    CLAMP_TO_EDGE: 0x812f,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    LINK_STATUS: 0x8b82,
    TRIANGLES: 0x0004,
    RGBA: 0x1908,
    RGBA_INTEGER: 0x8d99,
    RED: 0x1903,
    FLOAT: 0x1406,
    HALF_FLOAT: 0x140b,
    BYTE: 0x1400,
    RGBA32F: 0x8814,
    RGBA16F: 0x881a,
    RGBA32I: 0x8d82,
    RGBA8I: 0x8d8e,
    R32F: 0x822e,
    INT: 0x1404,
    COLOR_ATTACHMENT1: 0x8ce1,
    COLOR_ATTACHMENT2: 0x8ce2,
    COLOR_ATTACHMENT3: 0x8ce3,
    PIXEL_PACK_BUFFER: 0x88eb,
    STREAM_READ: 0x88e1,
    SYNC_GPU_COMMANDS_COMPLETE: 0x9117,
    TIMEOUT_EXPIRED: 0x911b,
    WAIT_FAILED: 0x911d,
    MAX_TEXTURE_SIZE: 0x0d33,
    MAX_DRAW_BUFFERS: 0x8824,
    MAX_ARRAY_TEXTURE_LAYERS: 0x88ff,
    getExtension: (name: string) => (name === 'WEBGL_lose_context' ? { loseContext: () => undefined } : {}),
    getParameter: (param: number) => (param === 0x0d33 ? 16384 : param === 0x8824 ? 8 : 2048),
    createFramebuffer: () => ({}),
    bindFramebuffer: () => undefined,
    framebufferTexture2D: () => undefined,
    framebufferTextureLayer: () => undefined,
    drawBuffers: () => undefined,
    createShader: () => ({}),
    shaderSource: () => undefined,
    compileShader: () => undefined,
    createProgram: () => ({}),
    attachShader: () => undefined,
    linkProgram: () => undefined,
    getProgramParameter: () => true,
    deleteShader: () => undefined,
    useProgram: () => undefined,
    getUniformLocation: () => ({}),
    uniform1i: () => undefined,
    uniform3iv: () => undefined,
    uniform4iv: () => undefined,
    activeTexture: () => undefined,
    viewport: () => undefined,
    drawArrays: () => undefined,
    createTexture: () => ({ bytes: 0 }),
    bindTexture: (_target: number, texture: { bytes: number } | null) => { bound = texture; },
    texParameteri: () => undefined,
    texImage2D: (_t: number, _l: number, internal: number, w: number, h: number) => {
      if (!bound) return;
      const prev = sizes.get(bound) ?? 0;
      const next = w * h * bytesPerTexel(internal);
      bytes += next - prev;
      sizes.set(bound, next);
      if (bytes > peakBytes) peakBytes = bytes;
    },
    texImage3D: (_t: number, _l: number, internal: number, w: number, h: number, d: number) => {
      if (!bound) return;
      const prev = sizes.get(bound) ?? 0;
      const next = w * h * d * bytesPerTexel(internal);
      bytes += next - prev;
      sizes.set(bound, next);
      if (bytes > peakBytes) peakBytes = bytes;
    },
    texSubImage2D: () => undefined,
    texSubImage3D: () => undefined,
    deleteTexture: (texture: unknown) => {
      const prev = sizes.get(texture) ?? 0;
      bytes -= prev;
      sizes.delete(texture);
    },
    createBuffer: () => ({}),
    bindBuffer: () => undefined,
    bufferData: () => undefined,
    readPixels: () => undefined,
    getBufferSubData: (_t: number, _o: number, dst: Float32Array) => { dst.fill(0); },
    deleteBuffer: () => undefined,
    fenceSync: () => ({}),
    flush: () => undefined,
    clientWaitSync: () => 0x911a,
    deleteSync: () => undefined,
    isContextLost: () => false,
    getError: () => 0,
  };
  return { gl, bytes: () => bytes, peakBytes: () => peakBytes };
}

describe('memory bounds across repeated brush strokes', () => {
  it('bounds WebGL2 texture memory when prompt sizes vary across strokes', async () => {
    const tracker = trackingGl();
    const prevOffscreen = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class {
      getContext(): unknown { return tracker.gl; }
    } as unknown as typeof OffscreenCanvas;
    try {
      const kernels = createGlKernels(model);
      if (!kernels) throw new Error('expected webgl2 kernels');
      const embedding = kernels.input(new Float32Array(GRID * GRID * 256), GRID, GRID, 256);
      const early = kernels.input(new Float32Array(GRID * GRID * 128), GRID, GRID, 128);
      const decoder = createMaskDecoder(kernels, model, { embedding, early });
      for (let i = 1; i <= 50; i++) await decoder.answer(hintsWithPoints(i));
      const held = tracker.bytes();
      const peak = tracker.peakBytes();
      decoder.free();
      kernels.dispose();
      // Weights + embedding/detail + fixed caches are ~25 MiB; without bounding spares this climbs past 1,000 MiB.
      expect(held).toBeLessThan(64 * 1024 * 1024);
      expect(peak).toBeLessThan(160 * 1024 * 1024);
    } finally {
      globalThis.OffscreenCanvas = prevOffscreen;
    }
  });

  it('bounds WebAssembly linear memory when prompt sizes vary across strokes', async () => {
    const origMemory = WebAssembly.Memory;
    const memories: WebAssembly.Memory[] = [];
    WebAssembly.Memory = function (desc: WebAssembly.MemoryDescriptor) {
      const mem = new origMemory(desc);
      memories.push(mem);
      return mem;
    } as unknown as typeof WebAssembly.Memory;
    try {
      const kernels = await createWasmKernels(model);
      const embedding = kernels.input(new Float32Array(GRID * GRID * 256), GRID, GRID, 256);
      const early = kernels.input(new Float32Array(GRID * GRID * 128), GRID, GRID, 128);
      const decoder = createMaskDecoder(kernels, model, { embedding, early });
      await decoder.answer(hintsWithPoints(1));
      const afterFirst = memories.reduce((sum, mem) => sum + mem.buffer.byteLength, 0);
      for (let i = 2; i <= 30; i++) await decoder.answer(hintsWithPoints(i));
      const afterMany = memories.reduce((sum, mem) => sum + mem.buffer.byteLength, 0);
      decoder.free();
      kernels.dispose();
      // Without coalescing freed blocks in WasmMemory, linear memory grows monotonically by >50 MiB over 30 strokes.
      expect(afterMany - afterFirst).toBeLessThan(4 * 1024 * 1024);
    } finally {
      WebAssembly.Memory = origMemory;
    }
  });
});
