import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import factory from 'tesseract.js-core/tesseract-core-simd-lstm.js';
import { OcrSession } from '../../../src/scan/ocr/OcrSession';
import type { OcrReader } from '../../../src/scan/ocr/ocrTypes';
import { startTesseract } from '../../../src/scan/ocr/startTesseract';
import { TESSERACT_WASM_FILE } from '../../../src/scan/ocr/tesseractFiles';
import type { GrayImage, OcrLine } from '../../../src/scan/scanTypes';
import { LANGUAGE_MODEL, readLanguageModel, type LanguageModel } from '../../../vite/ocrLanguageModel.mts';

/**
 * The plugin's recogniser under Node, for tests and measurements: the same Tesseract build and
 * the same language model, read from `node_modules` instead of the bundle, in this thread.
 */

const require = createRequire(import.meta.url);

export interface NodeOcrOptions {
  /** Another language model than the plugin's, to compare them. */
  readonly model?: LanguageModel;
}

export async function createNodeOcrEngine(options: NodeOcrOptions = {}): Promise<OcrReader> {
  const model = options.model ?? LANGUAGE_MODEL;
  const wasm = await WebAssembly.compile(await readFile(require.resolve(TESSERACT_WASM_FILE)));
  const session = new OcrSession(await startTesseract(factory, wasm), { fileName: model.fileName, bytes: readLanguageModel(model) });
  return {
    recognise: async (image: GrayImage): Promise<OcrLine[]> => session.recognise(image),
    recognisePage: async (image: GrayImage): Promise<OcrLine[]> => session.recognisePage(image),
    recogniseDigits: async (image: GrayImage): Promise<string> => session.recogniseDigits(image),
    recogniseLine: async (image: GrayImage): Promise<string> => session.recogniseLine(image),
    dispose: async (): Promise<void> => session.dispose(),
  };
}
