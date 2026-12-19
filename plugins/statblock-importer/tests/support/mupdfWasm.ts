import { commands } from 'vitest/browser';

/** Where npm may place the importer's MuPDF, in Node's order: the importer's own packages, then the repository's. */
const PLACES = ['plugins/statblock-importer/node_modules', 'node_modules'];

/**
 * The importer's MuPDF wasm, compiled. Atlas's browser tests read files from the repository's root, and npm places
 * MuPDF in the importer's folder or hoists it to the root, as the other packages there ask.
 */
export async function compiledMupdf(): Promise<WebAssembly.Module> {
  for (const place of PLACES) {
    const base64 = await commands.readFile(`${place}/mupdf/dist/mupdf-wasm.wasm`, 'base64').catch(() => null);
    if (base64 !== null) return WebAssembly.compile(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
  }
  throw new Error('MuPDF is not installed');
}
