import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { lstmComponents } from './traineddata.mts';

/**
 * The language data the recogniser reads with. `LANGUAGE_MODEL` is the only place that names it:
 * the build inlines the file it points to (`tesseractBundle.mts`), and the recogniser under Node
 * (`tests/scan/ocr/nodeOcrEngine.ts`) reads the same file from disk.
 */

export interface LanguageModel {
  /** The file's name in Tesseract's data folder: `<language code>.traineddata`. */
  readonly fileName: string;
  /** A file of an npm package, or a path relative to the plugin's folder (starting with `./`). */
  readonly source: string;
  /** Whether the source is gzipped. */
  readonly gzipped: boolean;
  /**
   * Whether to keep only the parts the LSTM recogniser reads (`lstmComponents`). The engine never
   * loads the others, so dropping them changes no result and makes the bundle smaller.
   */
  readonly lstmOnly: boolean;
  /** SHA-256 of the data as Tesseract gets it, so another file under the same name fails the build. */
  readonly sha256: string;
}

/**
 * English from Tesseract's `tessdata` repository at 4.1.0 (the integer model of `tessdata_best`):
 * the file distributions install as `eng.traineddata`, here without the legacy engine's parts.
 */
export const STANDARD_ENGLISH: LanguageModel = {
  fileName: 'eng.traineddata',
  source: '@tesseract.js-data/eng/4.0.0/eng.traineddata.gz',
  gzipped: true,
  lstmOnly: true,
  sha256: '906538558589e563fad743a10a7c4d4e041112c9d546b3f648ad42ad703e679f',
};

/**
 * To read with `tessdata_fast` instead (a smaller network: a third less time per picture, more
 * misread numbers), put its `eng.traineddata` into the plugin's folder and name it here, as
 * `{ fileName: 'eng.traineddata', source: './eng.traineddata', gzipped: false, lstmOnly: false, sha256: … }`.
 */
export const LANGUAGE_MODEL: LanguageModel = STANDARD_ENGLISH;

const require = createRequire(import.meta.url);
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function languageModelPath(model: LanguageModel): string {
  return model.source.startsWith('./') ? path.resolve(PLUGIN_ROOT, model.source) : require.resolve(model.source);
}

/** The data as Tesseract gets it; throws when it is not the file the model names. */
export function readLanguageModel(model: LanguageModel = LANGUAGE_MODEL): Uint8Array {
  const file = readFileSync(languageModelPath(model));
  const whole = model.gzipped ? gunzipSync(file) : file;
  const bytes = model.lstmOnly ? lstmComponents(whole) : new Uint8Array(whole);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== model.sha256) throw new Error(`${model.source} is not the language model named in ocrLanguageModel.mts (SHA-256 ${sha256}).`);
  return bytes;
}
