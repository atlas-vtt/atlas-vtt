import { OCR_MODEL_FILE, OCR_MODEL_GZIP_BASE64, TESSERACT_WASM_GZIP_BASE64 } from 'virtual:asi-ocr-payload';
import { gunzipBase64 } from './gunzipBase64';
import type { OcrPayload } from './OcrWorkerPool';

/**
 * Tesseract's wasm and the language model from the copies inlined in the bundle. Decoded and
 * compiled once for all workers: a compiled module is shared with a worker, so the workers hold
 * neither the encoded copies nor a compilation of their own.
 */
export async function inlinedOcrPayload(): Promise<OcrPayload> {
  const [wasm, bytes] = await Promise.all([gunzipBase64(TESSERACT_WASM_GZIP_BASE64), gunzipBase64(OCR_MODEL_GZIP_BASE64)]);
  return { wasm: await WebAssembly.compile(wasm), model: { fileName: OCR_MODEL_FILE, bytes } };
}
