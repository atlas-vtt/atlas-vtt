import { FIGURE_MODEL_GZIP_BASE64 } from 'virtual:asi-figure-model';
import { gunzipBase64 } from '../../scan/ocr/gunzipBase64';

/** The network's weights from the copy inlined in the code of the worker that cuts figures, of which there is only one. */
export function inlinedFigureModel(): Promise<Uint8Array<ArrayBuffer>> {
  return gunzipBase64(FIGURE_MODEL_GZIP_BASE64);
}
