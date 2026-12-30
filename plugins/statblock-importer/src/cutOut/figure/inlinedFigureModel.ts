import { FIGURE_MODEL_GZIP_BASE64 } from 'virtual:asi-figure-model';
import { gunzipBase64 } from '../../scan/ocr/gunzipBase64';

/**
 * The network's weights from the copy inlined in the bundle, for `createFigureFinder`. Import this where the plugin's
 * own thread runs and hand the bytes to the worker: a worker's code would carry the text into every worker.
 */
export function inlinedFigureModel(): Promise<Uint8Array<ArrayBuffer>> {
  return gunzipBase64(FIGURE_MODEL_GZIP_BASE64);
}
