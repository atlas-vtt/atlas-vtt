import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadMupdf } from '../../src/source/mupdfLoader';
import { openMupdf } from '../../src/source/mupdfSource';
import type { PdfLayer } from '../../src/source/pdfTypes';
import { WorkerHost } from '../../src/worker/workerHost';
import type { PageBitmap } from '../../src/worker/protocol';

/**
 * Builds a minimal valid PDF with four OCG objects:
 * - "Background" (default ON): red square at left (10..90, 100..180 in PDF bottom-left coords -> y 20..100 in page space)
 * - "GM Notes" (default OFF): blue square at right (110..190, 100..180 -> y 20..100)
 * - "" (unnamed internal layer, default ON): skipped from exposed layers
 * - Two OCGs both named "Overlay" (default ON): green squares at bottom-left and bottom-right, grouped together
 */
export function makeLayeredPdf(): Uint8Array {
  const objs: string[] = [];
  const add = (body: string): number => {
    objs.push(body);
    return objs.length;
  };
  add('<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R 6 0 R 7 0 R 8 0 R 9 0 R] /D << /BaseState /ON /OFF [6 0 R] /Order [5 0 R 6 0 R 7 0 R 8 0 R 9 0 R] >> >> >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Properties << /MC0 5 0 R /MC1 6 0 R /MC2 7 0 R /MC3 8 0 R /MC4 9 0 R >> >> /Contents 4 0 R >>');
  const stream = [
    '/OC /MC0 BDC',
    '1 0 0 rg 10 100 80 80 re f',
    'EMC',
    '/OC /MC1 BDC',
    '0 0 1 rg 110 100 80 80 re f',
    'EMC',
    '/OC /MC2 BDC',
    '0.5 0.5 0.5 rg 85 10 30 20 re f',
    'EMC',
    '/OC /MC3 BDC',
    '0 1 0 rg 10 20 60 50 re f',
    'EMC',
    '/OC /MC4 BDC',
    '0 1 0 rg 130 20 60 50 re f',
    'EMC',
  ].join('\n');
  add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  add('<< /Type /OCG /Name (Background) >>');
  add('<< /Type /OCG /Name (GM Notes) >>');
  add('<< /Type /OCG /Name () >>');
  add('<< /Type /OCG /Name (Overlay) >>');
  add('<< /Type /OCG /Name (Overlay) >>');

  let out = '%PDF-1.5\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefPos = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

function pixelAt(rgba: Uint8ClampedArray, width: number, x: number, y: number): [number, number, number] {
  const at = (y * width + x) * 4;
  return [rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0];
}

describe('PDF optional content groups (layers)', () => {
  it('lists named layers, skips unnamed ones, groups duplicates, and updates rendered pixels on toggle', async () => {
    const runtime = await loadMupdf();
    const bytes = makeLayeredPdf();
    const outcome = openMupdf(runtime.mupdf, { bytes, sha256: 'a'.repeat(64) });
    expect(outcome.kind).toBe('opened');
    if (outcome.kind !== 'opened') return;
    try {
      const layers = outcome.source.layers?.() ?? [];
      expect(layers.map((layer) => ({ name: layer.name, visible: layer.visible, defaultVisible: layer.defaultVisible }))).toEqual(
        expect.arrayContaining([
          { name: 'Background', visible: true, defaultVisible: true },
          { name: 'GM Notes', visible: false, defaultVisible: false },
          { name: 'Overlay', visible: true, defaultVisible: true },
        ]),
      );
      expect(layers).toHaveLength(3);

      const before = outcome.source.renderPage(0, 1);
      expect(pixelAt(before.rgba, before.width, 50, 60)).toEqual([255, 0, 0]);
      expect(pixelAt(before.rgba, before.width, 150, 60)).toEqual([255, 255, 255]);
      expect(pixelAt(before.rgba, before.width, 40, 155)).toEqual([0, 255, 0]);
      expect(pixelAt(before.rgba, before.width, 160, 155)).toEqual([0, 255, 0]);

      const bg = layers.find((layer) => layer.name === 'Background')!;
      const gm = layers.find((layer) => layer.name === 'GM Notes')!;
      const overlay = layers.find((layer) => layer.name === 'Overlay')!;
      outcome.source.setLayerVisible?.(bg.index, false);
      outcome.source.setLayerVisible?.(gm.index, true);
      const afterLayers = outcome.source.setLayerVisible?.(overlay.index, false) ?? [];

      expect(afterLayers.find((layer) => layer.name === 'Background')?.visible).toBe(false);
      expect(afterLayers.find((layer) => layer.name === 'GM Notes')?.visible).toBe(true);
      expect(afterLayers.find((layer) => layer.name === 'Overlay')?.visible).toBe(false);

      const after = outcome.source.renderPage(0, 1);
      expect(pixelAt(after.rgba, after.width, 50, 60)).toEqual([255, 255, 255]);
      expect(pixelAt(after.rgba, after.width, 150, 60)).toEqual([0, 0, 255]);
      // Both OCGs sharing the name "Overlay" switched off together.
      expect(pixelAt(after.rgba, after.width, 40, 155)).toEqual([255, 255, 255]);
      expect(pixelAt(after.rgba, after.width, 160, 155)).toEqual([255, 255, 255]);

      const reset = outcome.source.applyLayerOverrides?.({}) ?? [];
      expect(reset.every((layer) => layer.visible === layer.defaultVisible)).toBe(true);
      const restored = outcome.source.renderPage(0, 1);
      expect(pixelAt(restored.rgba, restored.width, 50, 60)).toEqual([255, 0, 0]);
      expect(pixelAt(restored.rgba, restored.width, 150, 60)).toEqual([255, 255, 255]);
    } finally {
      outcome.source.close();
    }
  });

  it('applies saved layer overrides on open and toggles through WorkerHost', async () => {
    const bytes = makeLayeredPdf();
    const host = new WorkerHost({
      loadRuntime: loadMupdf,
      sha256: (data) => Promise.resolve(createHash('sha256').update(data).digest('hex')),
    });
    const opened = await host.handle({
      method: 'open',
      file: new Blob([bytes]),
      layers: { Background: false, 'GM Notes': true },
    });
    expect(opened.result).toMatchObject({ kind: 'opened' });

    const listed = (await host.handle({ method: 'layers' })).result as PdfLayer[];
    expect(listed.find((layer) => layer.name === 'Background')?.visible).toBe(false);
    expect(listed.find((layer) => layer.name === 'GM Notes')?.visible).toBe(true);

    const rendered = (await host.handle({ method: 'render', page: 0, rect: null, scale: 1 })).result as PageBitmap;
    expect(rendered.rgba).not.toBeNull();
    expect(pixelAt(rendered.rgba!, rendered.width, 50, 60)).toEqual([255, 255, 255]);
    expect(pixelAt(rendered.rgba!, rendered.width, 150, 60)).toEqual([0, 0, 255]);

    const reset = (await host.handle({ method: 'apply-layers', layers: {} })).result as PdfLayer[];
    expect(reset.find((layer) => layer.name === 'Background')?.visible).toBe(true);
    expect(reset.find((layer) => layer.name === 'GM Notes')?.visible).toBe(false);
    await host.handle({ method: 'close' });
  });
});
