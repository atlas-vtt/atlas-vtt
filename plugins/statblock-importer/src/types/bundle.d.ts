declare module 'virtual:asi-mupdf-wasm' {
  /** MuPDF's wasm, gzipped, base64-encoded. */
  export const MUPDF_WASM_GZIP_BASE64: string;
  /** SHA-256 of the unmodified wasm file of the `mupdf` npm package. */
  export const MUPDF_WASM_SHA256: string;
  export const MUPDF_WASM_BYTES: number;
}

declare module '*?worker&inline' {
  const InlineWorker: new (options?: { name?: string }) => Worker;
  export default InlineWorker;
}

declare module '*.ogg?inline' {
  /** The recording as a `data:` URL in base64. */
  const dataUrl: string;
  export default dataUrl;
}

declare module '*.css?raw' {
  /** The stylesheet's text, unprocessed. */
  const css: string;
  export default css;
}

declare module '*.md?raw' {
  /** The file's text, as written. */
  const text: string;
  export default text;
}
