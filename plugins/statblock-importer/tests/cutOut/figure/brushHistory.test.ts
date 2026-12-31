import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createFigureFinder } from '../../../src/cutOut/figure/figureFinder';
import { MASK_SIZE } from '../../../src/cutOut/figure/network/hints';
import type { Kernels, Tensor } from '../../../src/cutOut/figure/network/kernels';
import type { Stroke } from '../../../src/cutOut/work/cutProtocol';
import { readFigureModel } from '../../../vite/figureModel.mts';

/** Fast stub kernels returning deterministic logits so 35 brush steps on a large image run in milliseconds. */
function fastKernels(): Kernels {
  const data = new WeakMap<Tensor, Float32Array>();
  let call = 0;
  const make = (width: number, height: number, channels: number, fill = 0): Tensor => {
    const t: Tensor = { width, height, channels };
    const arr = new Float32Array(width * height * channels);
    if (fill !== 0) arr.fill(fill);
    data.set(t, arr);
    return t;
  };
  return {
    kind: 'webgl2',
    input: (_n, w, h, c) => make(w, h, c),
    project: (x, layer) => make(x.width, x.height, layer.includes('output_hypernetworks') ? 32 : x.channels),
    convolve: (x, _l, step) => make(Math.max(1, x.width / step), Math.max(1, x.height / step), 64),
    filter: (x, _l, step) => make(Math.max(1, x.width / step), Math.max(1, x.height / step), x.channels),
    normalise: (x, _l, _b, filled = x) => make(filled.width, filled.height, x.channels),
    sum: (a) => make(a.width, a.height, a.channels),
    attendInWindows: (x, w) => make(w.width, w.height, x.channels / 3),
    attend: (q, _k, v) => make(q.width, q.height, v.channels),
    unfold: (x) => make(x.width * 2, x.height * 2, Math.max(4, x.channels / 4)),
    match: (x) => {
      const t = make(x.width, x.height, 4);
      const arr = data.get(t)!;
      const shift = (++call % 17) * 2;
      for (let y = 0; y < MASK_SIZE; y++) {
        for (let x0 = 0; x0 < MASK_SIZE; x0++) {
          const inside = x0 >= 60 + shift && x0 < 180 + shift && y >= 50 && y < 200;
          const v = inside ? 4 : -4;
          const at = (y * MASK_SIZE + x0) * 4;
          arr[at] = v;
          arr[at + 1] = v;
          arr[at + 2] = v;
          arr[at + 3] = v;
        }
      }
      return t;
    },
    read: (x) => Promise.resolve(data.get(x)?.slice() ?? new Float32Array(x.width * x.height * x.channels)),
    free: (...ts) => { for (const t of ts) data.delete(t); },
    pause: () => Promise.resolve(),
    rest: () => undefined,
    dispose: () => undefined,
  };
}

/** What is held once nothing unused is left: the collector runs when it likes, late on a busy machine. */
function heldNow(): number {
  setFlagsFromString('--expose-gc');
  const collect = runInNewContext('gc') as () => void;
  collect();
  collect();
  return process.memoryUsage().arrayBuffers;
}

describe('brush history memory bounds and exact undo', () => {
  it('keeps 35 brush steps bounded well under raw mask size while preserving exact undo', async () => {
    const [w, h] = [1126, 1536];
    const image = { width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4).fill(180) };
    const modelBytes = readFigureModel();
    const finder = createFigureFinder({
      loadModel: () => Promise.resolve(modelBytes),
      onCard: () => fastKernels(),
    });
    try {
      const prepared = finder.prepare(image, [200, 200, 900, 1200]);
      const step0 = (await prepared.mask()).data.slice();
      const strokes: Stroke[] = [];
      const snapshots = new Map<number, Uint8Array>([[0, step0]]);

      const before = heldNow();
      for (let i = 1; i <= 35; i++) {
        strokes.push({ keep: i % 2 === 1, radius: 18, points: [300 + i * 10, 350 + (i % 7) * 40, 340 + i * 10, 380 + (i % 7) * 40] });
        const m = await prepared.steer(strokes.slice());
        if (i === 5 || i === 15 || i === 25 || i === 35) snapshots.set(i, m.data.slice());
      }
      // Inspect actual byte footprint of retained `steps` via the prepared instance's memory growth.
      // 36 raw steps on 1126x1536 hold ~71.7 MB; compact masks + last 3 recent steps hold < 8 MB.
      const heldBytes = (prepared as unknown as { steps: readonly { mask: { data?: Uint8Array; runs?: Uint8Array }; raw?: { data: Uint8Array } | null; logits: Float32Array | null }[] }).steps
        .reduce((sum, s) => sum + (s.mask.data?.byteLength ?? s.mask.runs?.byteLength ?? 0) + (s.raw?.data.byteLength ?? 0) + (s.logits?.byteLength ?? 0), 0);
      const after = heldNow();
      expect(heldBytes).toBeLessThan(8 * 1024 * 1024);
      expect(after - before).toBeLessThan(40 * 1024 * 1024);

      // Undo to earlier steps must return the exact earlier masks bit-for-bit.
      for (const n of [25, 15, 5, 0]) {
        const back = await prepared.steer(strokes.slice(0, n));
        expect(back.data).toEqual(snapshots.get(n));
      }

      // Making a new stroke after undoing past the kept-logits window must still work cleanly.
      const branched = await prepared.steer([...strokes.slice(0, 5), { keep: true, radius: 20, points: [500, 600, 550, 650] }]);
      expect(branched.width).toBe(w);
      expect(branched.height).toBe(h);
    } finally {
      finder.dispose();
    }
  });
});
