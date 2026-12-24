import * as mupdf from 'mupdf';

/**
 * Encrypted variants of a fixture, written by MuPDF (pdf-lib cannot encrypt): one that needs a
 * password, and one anyone can open whose permissions forbid copying text.
 */

/** PDF permission bits: every right except copying text (bit 5) and extraction for accessibility (bit 10). */
const NO_COPYING = -1 & ~16 & ~512;

function rewrite(bytes: Uint8Array, options: string): Uint8Array {
  const doc = new mupdf.PDFDocument(bytes);
  try {
    const buffer = doc.saveToBuffer(options);
    try {
      return buffer.asUint8Array().slice();
    } finally {
      buffer.destroy();
    }
  } finally {
    doc.destroy();
  }
}

export function withPassword(bytes: Uint8Array, password: string): Uint8Array {
  return rewrite(bytes, `encrypt=aes-256,user-password=${password},owner-password=${password}-owner`);
}

export function withoutCopying(bytes: Uint8Array): Uint8Array {
  return rewrite(bytes, `encrypt=aes-128,owner-password=owner-only,permissions=${NO_COPYING}`);
}
