declare module 'tesseract.js-core/tesseract-core-simd-lstm.js' {
  /** The LSTM-only build for WebAssembly SIMD; its wasm is `tesseract-core-simd-lstm.wasm` beside it. */
  const factory: import('./tesseractCore').TesseractCoreFactory;
  export default factory;
}

declare module 'virtual:asi-ocr-payload' {
  /** The wasm of `tesseract.js-core`, unmodified, gzipped and base64-encoded. */
  export const TESSERACT_WASM_GZIP_BASE64: string;
  /** The language model of `vite/ocrLanguageModel.mts`, gzipped and base64-encoded. */
  export const OCR_MODEL_GZIP_BASE64: string;
  /** The model's name in Tesseract's data folder. */
  export const OCR_MODEL_FILE: string;
}
