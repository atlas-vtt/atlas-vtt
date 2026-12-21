import type { PdfWorkers } from './pdfDocument';
import type { GrayImage } from '../scan/scanTypes';
import type { PdfDocInfo } from '../source/pdfTypes';
import type { PdfWorkerClient } from '../worker/PdfWorkerClient';
import { WorkerTaskError, type PdfFileInput } from '../worker/protocol';
import type { ReaderPages } from '../scanJob/reading/statblockReader';

/**
 * The open PDF's pages for the reader, served by the PDF worker: MuPDF never runs in the window.
 * A page the worker cannot give (it hangs or fails) is handed on blank and listed in `skipped`, so
 * one bad page does not end the book; a reading that was stopped still ends.
 */

/** A whole page at the recogniser's width can take longer than a region for a card. */
const GRAY_HANG_MS = 60_000;

/**
 * How many more PDF workers draw pages beside the first: a page of a scan takes about a second to
 * draw, and each worker keeps its own copy of the file, so two more at most and none on a small machine.
 */
export function renderHelpers(): number {
  return Math.max(0, Math.min(2, Math.floor(navigator.hardwareConcurrency / 4) - 1));
}

function ended(error: unknown): boolean {
  return error instanceof WorkerTaskError && (error.kind === 'aborted' || error.kind === 'disposed' || error.kind === 'no-document' || error.kind === 'no-extraction');
}

function blankPage(info: PdfDocInfo, page: number, width: number): GrayImage {
  const size = info.pages[page];
  const pixelWidth = Math.max(1, Math.round(width));
  const pixelHeight = Math.max(1, Math.round(size ? (pixelWidth * size.height) / Math.max(1, size.width) : pixelWidth));
  return { width: pixelWidth, height: pixelHeight, data: new Uint8Array(pixelWidth * pixelHeight).fill(255) };
}

type PageClient = Pick<PdfWorkerClient, 'call'>;

/**
 * `clients` all hold the same PDF open. The first answers for the text; pictures of pages go to
 * whichever is rendering least, so several pages are drawn at once.
 */
export function workerScanPages(clients: PageClient | readonly PageClient[], info: PdfDocInfo, signal: AbortSignal): ReaderPages {
  const renderers: readonly PageClient[] = Array.isArray(clients) ? clients : [clients as PageClient];
  const client = renderers[0] as PageClient;
  const busy = renderers.map(() => 0);
  const skipped: number[] = [];
  const skip = (page: number, error: unknown): void => {
    if (ended(error)) throw error;
    if (!skipped.includes(page)) skipped.push(page);
  };
  return {
    worker: client,
    skipped,
    pageCount: () => info.pageCount,
    pageSize: (page) => {
      const size = info.pages[page];
      return { width: size?.width ?? 0, height: size?.height ?? 0 };
    },
    layerLines: async (page) => {
      try {
        return await client.call({ method: 'scan-layer', page }, { signal });
      } catch (error: unknown) {
        skip(page, error);
        return [];
      }
    },
    renderGray: async (page, width) => {
      const idlest = busy.indexOf(Math.min(...busy));
      busy[idlest] = (busy[idlest] ?? 0) + 1;
      try {
        return await (renderers[idlest] as PageClient).call({ method: 'scan-gray', page, width }, { signal, hangMs: GRAY_HANG_MS });
      } catch (error: unknown) {
        skip(page, error);
        return blankPage(info, page, width);
      } finally {
        busy[idlest] = (busy[idlest] ?? 1) - 1;
      }
    },
  };
}

/** What opening more workers on the PDF needs: its file input, and a worker made and let go. */
export interface RendererSource {
  readonly file: () => Promise<PdfFileInput | null>;
  /** What the PDF was found to be, while its file has not changed since. */
  readonly known: () => PdfDocInfo | null;
  readonly workers: PdfWorkers;
  readonly layers?: () => Readonly<Record<string, boolean>> | undefined;
}

/** Further workers holding the same PDF, which only draw pages while the book is read. One that cannot open is done without. */
export async function openRenderers(count: number, source: RendererSource): Promise<PdfWorkerClient[]> {
  const input = count > 0 ? await source.file() : null;
  if (!input) return [];
  // A path or Blob is shared across helpers without copying; raw bytes transfer directly for one helper or wrap once in a Blob for several.
  const file: PdfFileInput = input instanceof ArrayBuffer && count > 1 ? new Blob([input], { type: 'application/pdf' }) : input;
  const known = source.known();
  const overrides = source.layers?.();
  const hasLayers = overrides && Object.keys(overrides).length > 0;
  const opened = await Promise.all(Array.from({ length: count }, async (): Promise<PdfWorkerClient | null> => {
    const client = source.workers.create();
    try {
      const transfer: Transferable[] = file instanceof ArrayBuffer ? [file] : [];
      if ((await client.call({ method: 'open', file, known, ...(hasLayers ? { layers: overrides } : {}) }, { transfer })).kind === 'opened') return client;
    } catch {
      // falls through: the reading goes on with the workers that did open
    }
    source.workers.release(client);
    return null;
  }));
  return opened.filter((client): client is PdfWorkerClient => client !== null);
}
