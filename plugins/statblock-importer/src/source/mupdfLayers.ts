import type { Document } from 'mupdf';
import type { Mupdf } from './mupdfLoader';
import type { PdfLayer } from './pdfTypes';

interface LayerGroup {
  readonly index: number;
  readonly indices: readonly number[];
  readonly name: string;
  readonly defaultVisible: boolean;
}

/**
 * Optional content groups (PDF layers) of an open MuPDF document. Unnamed internal layers are skipped, and OCGs that
 * share a trimmed name are grouped under the first index so toggling one switches all of them together. Default
 * visibility is captured before any override is applied.
 */
export class MupdfLayers {
  private groups: readonly LayerGroup[] | null = null;

  constructor(private readonly mupdf: Mupdf, private readonly doc: Document) {}

  list(): PdfLayer[] {
    const pdf = this.pdfDocument();
    if (!pdf) return [];
    return this.ensureGroups(pdf).map((group) => ({
      index: group.index,
      name: group.name,
      visible: pdf.isLayerVisible(group.index),
      defaultVisible: group.defaultVisible,
    }));
  }

  setVisible(index: number, visible: boolean): PdfLayer[] {
    const pdf = this.pdfDocument();
    if (!pdf) return [];
    const groups = this.ensureGroups(pdf);
    const target = groups.find((group) => group.index === index || group.indices.includes(index));
    if (target) {
      for (const raw of target.indices) pdf.setLayerVisible(raw, visible);
    }
    return this.list();
  }

  applyOverrides(overrides: Readonly<Record<string, boolean>>): PdfLayer[] {
    const pdf = this.pdfDocument();
    if (!pdf) return [];
    for (const group of this.ensureGroups(pdf)) {
      const next = overrides[group.name] ?? group.defaultVisible;
      for (const raw of group.indices) pdf.setLayerVisible(raw, next);
    }
    return this.list();
  }

  private pdfDocument(): InstanceType<Mupdf['PDFDocument']> | null {
    return this.doc instanceof this.mupdf.PDFDocument ? this.doc : null;
  }

  private ensureGroups(pdf: InstanceType<Mupdf['PDFDocument']>): readonly LayerGroup[] {
    if (this.groups !== null) return this.groups;
    const count = pdf.countLayers();
    const byName = new Map<string, { index: number; indices: number[]; name: string; defaultVisible: boolean }>();
    const ordered: { index: number; indices: number[]; name: string; defaultVisible: boolean }[] = [];
    for (let i = 0; i < count; i++) {
      const name = pdf.getLayerName(i).trim();
      if (!name) continue;
      const existing = byName.get(name);
      if (existing) {
        existing.indices.push(i);
      } else {
        const group = { index: i, indices: [i], name, defaultVisible: pdf.isLayerVisible(i) };
        byName.set(name, group);
        ordered.push(group);
      }
    }
    this.groups = ordered;
    return ordered;
  }
}
