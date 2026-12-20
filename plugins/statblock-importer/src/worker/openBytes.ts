import type { PdfDocInfo } from '../source/pdfTypes';
import type { PdfWorkerClient, RequestOf } from './PdfWorkerClient';
import { WorkerTaskError, type OpenResult, type PdfFileInput } from './protocol';

/** The bytes of an open request that are handed to the worker rather than copied. */
export function transferOf(request: RequestOf<'open'>): Transferable[] {
  return request.file instanceof ArrayBuffer ? [request.file] : [];
}

/**
 * Opens a PDF in `client` from a file path, Blob/File, or transferred bytes, telling `read` how many of its bytes are
 * hashed; a worker started again asks `file` anew. `null` where the file is gone.
 */
export async function openBytes(
  client: PdfWorkerClient,
  file: () => Promise<PdfFileInput | null>,
  known: () => Promise<PdfDocInfo | null> | PdfDocInfo | null,
  sampleText = true,
  read?: (bytes: number, total: number) => void,
  layers?: () => Readonly<Record<string, boolean>> | undefined,
): Promise<OpenResult | null> {
  const request = async (): Promise<RequestOf<'open'> | null> => {
    const [input, info] = await Promise.all([file(), known()]);
    const overrides = layers?.();
    const hasLayers = overrides && Object.keys(overrides).length > 0;
    return input && { method: 'open', file: input, known: info, ...(sampleText ? {} : { sampleText: false }), ...(hasLayers ? { layers: overrides } : {}) };
  };
  const first = await request();
  if (!first) return null;
  try {
    return await client.call(first, { transfer: transferOf(first), reopen: request, ...(read ? { onRead: read } : {}) });
  } catch (error: unknown) {
    if (error instanceof WorkerTaskError && error.kind === 'file-gone') return null;
    throw error;
  }
}
