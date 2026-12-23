/*
 * A small book for the reader's tests: text to select, a link to another page, a link to a website,
 * a nested outline, and a page whose MediaBox and CropBox do not start at the origin, so page space
 * and PDF user space differ there. Every place is handed back in PDF user space.
 */
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFString, StandardFonts, type PDFDict, type PDFPage, type PDFRef } from 'pdf-lib';

export const READER_URL = 'https://example.com/rules';

export interface ReaderBookFacts {
  /** The internal link on page 0: its box in user space, and the place it leads to on page 2. */
  readonly pageLink: { readonly rect: readonly [number, number, number, number]; readonly page: number; readonly top: number };
  readonly urlLink: { readonly rect: readonly [number, number, number, number]; readonly url: string };
  /** Page 1's boxes in user space, as `[x0, y0, x1, y1]`. */
  readonly shifted: { readonly page: number; readonly mediaBox: readonly [number, number, number, number]; readonly cropBox: readonly [number, number, number, number]; readonly text: string; readonly baseline: readonly [number, number] };
  readonly firstLine: string;
}

function annotation(doc: PDFDocument, page: PDFPage, rect: readonly number[], extra: Record<string, unknown>): void {
  const link = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [...rect], Border: [0, 0, 0], ...extra });
  const ref = doc.context.register(link);
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray) ?? doc.context.obj([]);
  annots.push(ref);
  page.node.set(PDFName.of('Annots'), annots);
}

function destination(doc: PDFDocument, page: PDFRef, left: number, top: number): PDFArray {
  const array = doc.context.obj([]);
  array.push(page);
  array.push(PDFName.of('XYZ'));
  array.push(PDFNumber.of(left));
  array.push(PDFNumber.of(top));
  array.push(PDFNull);
  return array;
}

interface OutlineNode {
  readonly title: string;
  readonly page: PDFRef;
  readonly top: number;
  readonly children?: readonly OutlineNode[];
}

/** Writes `nodes` as outline items under `parent`, linked to each other; their first and last refs. */
function outlineItems(doc: PDFDocument, parent: PDFRef, nodes: readonly OutlineNode[]): { first: PDFRef; last: PDFRef; count: number } {
  const refs = nodes.map(() => doc.context.nextRef());
  let count = nodes.length;
  nodes.forEach((node, index) => {
    const item: PDFDict = doc.context.obj({ Title: PDFHexString.fromText(node.title), Parent: parent });
    item.set(PDFName.of('Dest'), destination(doc, node.page, 0, node.top));
    const before = refs[index - 1];
    const after = refs[index + 1];
    if (before) item.set(PDFName.of('Prev'), before);
    if (after) item.set(PDFName.of('Next'), after);
    const ref = refs[index];
    if (!ref) return;
    if (node.children?.length) {
      const children = outlineItems(doc, ref, node.children);
      item.set(PDFName.of('First'), children.first);
      item.set(PDFName.of('Last'), children.last);
      item.set(PDFName.of('Count'), PDFNumber.of(children.count));
      count += children.count;
    }
    doc.context.assign(ref, item);
  });
  const first = refs[0];
  const last = refs.at(-1);
  if (!first || !last) throw new Error('An outline needs items.');
  return { first, last, count };
}

export async function makeReaderBook(): Promise<{ bytes: Uint8Array; facts: ReaderBookFacts }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [doc.addPage([612, 792]), doc.addPage([612, 792]), doc.addPage([612, 792])];
  const [first, shifted, target] = pages;
  if (!first || !shifted || !target) throw new Error('The book needs three pages.');

  const firstLine = 'Open the gate of the old mill';
  first.drawText(firstLine, { x: 72, y: 700, size: 12, font });
  first.drawText('Second line of the page', { x: 72, y: 684, size: 12, font });
  first.drawText('See the target page', { x: 72, y: 604, size: 12, font });
  first.drawText('Rules online', { x: 72, y: 564, size: 12, font });
  target.drawText('Target', { x: 100, y: 490, size: 14, font });

  shifted.setMediaBox(-36, -18, 612, 792);
  shifted.setCropBox(18, 9, 500, 700);
  const text = 'Shifted page text';
  shifted.drawText(text, { x: 100, y: 600, size: 12, font });

  const pageLink = { rect: [70, 600, 190, 618] as const, page: 2, top: 500 };
  annotation(doc, first, pageLink.rect, { Dest: destination(doc, target.ref, 100, pageLink.top) });
  const urlLink = { rect: [70, 560, 150, 578] as const, url: READER_URL };
  annotation(doc, first, urlLink.rect, { A: doc.context.obj({ S: 'URI', URI: PDFString.of(READER_URL) }) });

  const outlines = doc.context.nextRef();
  const items = outlineItems(doc, outlines, [
    { title: 'First chapter', page: first.ref, top: 792, children: [{ title: 'The target', page: target.ref, top: 500 }] },
    { title: 'Second chapter', page: shifted.ref, top: 700 },
  ]);
  doc.context.assign(outlines, doc.context.obj({ Type: 'Outlines', First: items.first, Last: items.last, Count: items.count }));
  doc.catalog.set(PDFName.of('Outlines'), outlines);

  const bytes = await doc.save({ useObjectStreams: false });
  return {
    bytes,
    facts: {
      pageLink,
      urlLink,
      shifted: { page: 1, mediaBox: [-36, -18, 576, 774], cropBox: [18, 9, 518, 709], text, baseline: [100, 600] },
      firstLine,
    },
  };
}
