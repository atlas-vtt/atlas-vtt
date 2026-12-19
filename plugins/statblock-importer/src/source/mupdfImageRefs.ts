import type { PDFObject, PDFPage } from 'mupdf';
import type { ImagePlacement } from './pdfTypes';

/**
 * Tells the object number of the images a page draws, from its resources (and those of the forms
 * it draws), so the same picture on many pages is recognised without decoding it. MuPDF's image
 * blocks do not carry the number, so a placement is matched to the one resource image of its
 * pixel size; where two resources share a size, the placement keeps `xref: null`.
 */

export interface ResourceImage {
  readonly xref: number;
  readonly width: number;
  readonly height: number;
}

const MAX_FORM_DEPTH = 3;

function release(object: PDFObject): void {
  if (!object.isNull()) object.destroy();
}

function collect(resources: PDFObject, found: Map<number, ResourceImage>, depth: number): void {
  const xobjects = resources.get('XObject');
  try {
    if (!xobjects.isDictionary()) return;
    xobjects.forEach((entry: PDFObject) => {
      try {
        if (!entry.isIndirect()) return;
        const xref = entry.asIndirect();
        if (found.has(xref)) return;
        const subtype = entry.get('Subtype');
        try {
          const kind = subtype.isName() ? subtype.asName() : '';
          if (kind === 'Image') {
            found.set(xref, { xref, width: numberAt(entry, 'Width'), height: numberAt(entry, 'Height') });
          } else if (kind === 'Form' && depth < MAX_FORM_DEPTH) {
            const inner = entry.get('Resources');
            try {
              if (inner.isDictionary()) collect(inner, found, depth + 1);
            } finally {
              release(inner);
            }
          }
        } finally {
          release(subtype);
        }
      } finally {
        release(entry);
      }
    });
  } finally {
    release(xobjects);
  }
}

function numberAt(object: PDFObject, key: string): number {
  const value = object.get(key);
  try {
    return value.isNumber() ? value.asNumber() : 0;
  } finally {
    release(value);
  }
}

export function resourceImages(page: PDFPage): readonly ResourceImage[] {
  const found = new Map<number, ResourceImage>();
  const pageObject = page.getObject();
  try {
    const resources = pageObject.getInheritable('Resources');
    try {
      if (resources.isDictionary()) collect(resources, found, 0);
    } finally {
      release(resources);
    }
  } finally {
    release(pageObject);
  }
  return [...found.values()];
}

export function withXrefs(placements: readonly Omit<ImagePlacement, 'xref'>[], resources: readonly ResourceImage[]): ImagePlacement[] {
  return placements.map((placement) => {
    const matches = resources.filter((image) => image.width === placement.width && image.height === placement.height);
    return { ...placement, xref: matches.length === 1 ? matches[0]?.xref ?? null : null };
  });
}
