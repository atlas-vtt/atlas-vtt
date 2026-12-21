import type { DraftPdf } from '../book/pdfRecord';

/**
 * Finding a book's PDF again once it is no longer where it was: by its SHA-256, among the vault's
 * PDFs that can be it. Only a file of its size can have its hash, so only those are read, one of its
 * name first; a draft that does not know the size looks among the files of its name.
 */

/** A PDF of the vault as the library looks at it. */
export interface VaultPdf {
  readonly path: string;
  readonly name: string;
  readonly size: number;
}

/** The vault's PDFs that can be the book's, the likeliest first. Pure. */
export function pdfCandidates(pdf: Pick<DraftPdf, 'fileName' | 'byteLength'>, files: readonly VaultPdf[]): readonly VaultPdf[] {
  const name = pdf.fileName.toLowerCase();
  const named = (file: VaultPdf): number => (file.name === pdf.fileName ? 2 : file.name.toLowerCase() === name ? 1 : 0);
  const sized = pdf.byteLength === null ? files.filter((file) => named(file) > 0) : files.filter((file) => file.size === pdf.byteLength);
  return [...sized].sort((a, b) => named(b) - named(a) || a.path.localeCompare(b.path));
}

/**
 * The book's PDF where it is found without reading a file: at the place it last lay, else the one PDF of its name and
 * size. A PDF found so is checked by its hash when the book is opened. Pure.
 */
export function pdfAtHand(pdf: Pick<DraftPdf, 'vaultPath' | 'fileName' | 'byteLength'>, files: readonly VaultPdf[], has: (path: string) => boolean): string | null {
  const { vaultPath, byteLength } = pdf;
  if (vaultPath && has(vaultPath)) return vaultPath;
  if (byteLength === null) return null;
  const names = new Set([pdf.fileName, vaultPath?.slice(vaultPath.lastIndexOf('/') + 1)]);
  const alike = files.filter((file) => file.size === byteLength && names.has(file.name));
  return alike.length === 1 ? alike[0]?.path ?? null : null;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The vault path of the book's PDF; `null` where no PDF of the vault has its hash. */
export async function locatePdf(pdf: Pick<DraftPdf, 'sha256' | 'fileName' | 'byteLength'>, files: readonly VaultPdf[], read: (path: string) => Promise<ArrayBuffer | null>): Promise<string | null> {
  for (const file of pdfCandidates(pdf, files)) {
    const data = await read(file.path).catch(() => null);
    if (data && (await sha256Hex(data)) === pdf.sha256) return file.path;
  }
  return null;
}
