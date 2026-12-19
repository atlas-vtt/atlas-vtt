import { createOcrPool, defaultOcrPoolSize } from '../../scan/ocr/createOcrPool';
import type { RunRecogniser } from './bookRecognition';

/** The plugin's recogniser pool for one recognition of a Book's pages, as many workers as the machine spares. */
export function poolRecogniser(): RunRecogniser {
  const size = defaultOcrPoolSize();
  const pool = createOcrPool(size);
  return { reader: pool, size, dispose: () => pool.dispose() };
}
