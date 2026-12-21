/**
 * Browser-test entry for the real PDF worker: installs the wasm hook, evaluates MuPDF (which
 * production bundles inline at top level), then starts `pdfWorker` in its own Web Worker thread.
 */
import '../../src/worker/installWasm';
import 'mupdf';
import '../../src/worker/pdfWorker';
