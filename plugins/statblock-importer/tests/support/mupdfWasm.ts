import { commands } from 'vitest/browser';

/**
 * The importer's MuPDF wasm, compiled. Atlas's browser tests read files from the repository's root, and the importer's
 * packages lie in its own folder of it.
 */
export async function compiledMupdf(): Promise<WebAssembly.Module> {
  const base64 = await commands.readFile('plugins/statblock-importer/node_modules/mupdf/dist/mupdf-wasm.wasm', 'base64');
  return WebAssembly.compile(Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)));
}
