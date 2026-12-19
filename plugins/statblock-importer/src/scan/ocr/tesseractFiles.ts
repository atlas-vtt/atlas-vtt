/**
 * The build of `tesseract.js-core` the reader runs: the LSTM engine only, with WebAssembly SIMD
 * (every Electron that Obsidian runs on has it). The worker and the Node engine import this glue;
 * the build inlines this wasm.
 */
export const TESSERACT_GLUE_FILE = 'tesseract.js-core/tesseract-core-simd-lstm.js';
export const TESSERACT_WASM_FILE = 'tesseract.js-core/tesseract-core-simd-lstm.wasm';
