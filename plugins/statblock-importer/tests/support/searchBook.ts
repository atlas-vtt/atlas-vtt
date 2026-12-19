import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, rgb, StandardFonts, type PDFDict, type PDFRef } from 'pdf-lib';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import type { PdfWorkerClient } from '../../src/worker/PdfWorkerClient';

/**
 * An invented rule book for the search's browser tests, read by the plugin's own PDF worker: chapters named in the
 * outline and set as headings, sections set as smaller headings, and running text in which one word is a chapter's
 * title, one stands in most lines, one stands three times and one nowhere. A scanned twin has pictures and no text.
 */

export const CHAPTERS = [
  'The Salt Marches', 'Thornwake', 'Hollow Kings', 'Emberwright', 'The Glass Orchard', 'Mirefolk', 'Lantern Law',
  'The Drowned Bell', 'Ashen Pilgrims', 'Wardens of the Ridge', 'Cinder Court', 'The Long Thaw', 'Gallowmere',
  'Tidewrights', 'The Quiet Mill', 'Stormglass', 'Barrow Roads', 'The Ninth Gate', 'Willowreach', 'Old Thornwake Road',
] as const;

/** What the tests search for. */
export const WORDS = {
  /** A chapter's title, a second chapter's title in part, and a word of the text on a dozen pages. */
  title: 'thornwake',
  /** In most lines of the book. */
  common: 'warden',
  /** Three lines of the whole book. */
  rare: 'astrolabe',
  nowhere: 'zeppelin',
} as const;

const SECTIONS = ['Travel and weather', 'What the wardens know', 'Rumours', 'Encounters by night', 'Trade and tolls', 'Ruins'];
const NOUNS = ['gate', 'mill', 'lantern', 'ridge', 'hollow', 'ember', 'stone', 'river', 'thorn', 'ash', 'bell', 'tower', 'ford', 'orchard'];
const VERBS = ['keeps', 'guards', 'crosses', 'watches', 'opens', 'follows', 'leaves', 'finds', 'carries', 'burns'];
const LINES_PER_PAGE = 34;
const PAGES_PER_CHAPTER = 16;

/** One line of running text: most name a warden, every so often the title word, three in the book the rare one. `shift` makes another book of it. */
function lineOf(page: number, line: number, shift: number): string {
  const noun = (step: number): string => NOUNS[(page * 7 + line * 3 + step + shift * 5) % NOUNS.length] ?? 'gate';
  const verb = VERBS[(page + line * 5 + shift * 3) % VERBS.length] ?? 'keeps';
  if (shift === 0 && (page === 41 || page === 157 || page === 288) && line === 12) return `Under the ${noun(0)} lies a brass ${WORDS.rare}, turned to the ${noun(2)} star.`;
  if (page % 23 === (5 + shift * 4) % 23 && line % 9 === (4 + shift) % 9) return `Travellers from Thornwake pay the ${noun(1)} toll before the ${noun(3)} at dusk.`;
  if ((page + line) % 5 === 0) return `No road ${verb} the ${noun(0)} past the ${noun(1)}, and none returns by the ${noun(4)}.`;
  return `The ${noun(0)} warden ${verb} the ${noun(1)} by the old ${noun(2)}, as every warden of the ${noun(3)} has done.`;
}

function destination(doc: PDFDocument, page: PDFRef, top: number): PDFArray {
  const array = doc.context.obj([]);
  for (const part of [page, PDFName.of('XYZ'), PDFNumber.of(0), PDFNumber.of(top), PDFNull]) array.push(part);
  return array;
}

/** The chapters as the PDF's outline, in one level. */
function writeOutline(doc: PDFDocument, entries: readonly { readonly title: string; readonly page: PDFRef }[]): void {
  const outlines = doc.context.nextRef();
  const refs = entries.map(() => doc.context.nextRef());
  entries.forEach((entry, index) => {
    const item: PDFDict = doc.context.obj({ Title: PDFHexString.fromText(entry.title), Parent: outlines });
    item.set(PDFName.of('Dest'), destination(doc, entry.page, 760));
    const [before, after, ref] = [refs[index - 1], refs[index + 1], refs[index]];
    if (before) item.set(PDFName.of('Prev'), before);
    if (after) item.set(PDFName.of('Next'), after);
    if (ref) doc.context.assign(ref, item);
  });
  const [first, last] = [refs[0], refs.at(-1)];
  if (!first || !last) return;
  doc.context.assign(outlines, doc.context.obj({ Type: 'Outlines', First: first, Last: last, Count: entries.length }));
  doc.catalog.set(PDFName.of('Outlines'), outlines);
}

/**
 * The book: `pages` pages on tinted paper, or `white`; `scanned` draws a picture on each and no text. `shift` makes
 * another book of the same kind: its chapters in another order, its lines of other words, the title word on other pages.
 */
export async function searchPdf({ pages = CHAPTERS.length * PAGES_PER_CHAPTER, scanned = false, white = false, shift = 0 }: { pages?: number; scanned?: boolean; white?: boolean; shift?: number } = {}): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const body = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const chapters: { title: string; page: PDFRef }[] = [];
  for (let at = 0; at < pages; at++) {
    const page = doc.addPage([612, 792]);
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: white ? rgb(1, 1, 1) : rgb(0.97, 0.95, 0.9) });
    if (scanned) {
      page.drawRectangle({ x: 60, y: 120, width: 492, height: 560, color: rgb(0.82, 0.78, 0.7) });
      continue;
    }
    const chapter = CHAPTERS[(Math.floor(at / PAGES_PER_CHAPTER) + shift * 3) % CHAPTERS.length];
    let top = 716;
    if (chapter && at % PAGES_PER_CHAPTER === 0) {
      page.drawText(chapter, { x: 60, y: 716, size: 26, font: bold, color: rgb(0.45, 0.12, 0.1) });
      chapters.push({ title: chapter, page: page.ref });
      top = 676;
    }
    for (let line = 0; line < LINES_PER_PAGE; line++) {
      if (line === 14 && at % 4 === 1) {
        page.drawText(SECTIONS[(at >> 2) % SECTIONS.length] ?? 'Ruins', { x: 60, y: top - line * 18, size: 14, font: bold });
        continue;
      }
      page.drawText(lineOf(at, line, shift), { x: 60, y: top - line * 18, size: 11, font: body, color: rgb(0.1, 0.1, 0.1) });
    }
    page.drawText(String(at + 1), { x: 300, y: 36, size: 10, font: body });
  }
  if (!scanned) writeOutline(doc, chapters);
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

export async function sha256Of(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface HeldIndex {
  readonly workers: PdfWorkers;
  /** Lets the index be read to its end. */
  readonly release: () => void;
}

/** `workers` whose reading for the search index stops after `pages` pages until `release`, as a long book's goes on. */
export function heldIndex(workers: PdfWorkers, pages: number): HeldIndex {
  let read = 0;
  let open: () => void = () => undefined;
  const gate = new Promise<void>((done) => {
    open = done;
  });
  return {
    release: open,
    workers: {
      release: (client) => workers.release(client),
      create: (): PdfWorkerClient => {
        const client = workers.create();
        const call = client.call.bind(client);
        const held: PdfWorkerClient['call'] = async (request, options) => {
          if (request.method === 'index-pages') {
            if (read >= pages) await gate;
            read += (request as { readonly pages: readonly number[] }).pages.length;
          }
          return call(request, options);
        };
        client.call = held;
        return client;
      },
    },
  };
}
