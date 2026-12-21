import type { GrayImage, OcrLine, OcrWord } from '../scanTypes';
import type { OcrModel } from './ocrProtocol';
import type { TesseractRuntime } from './startTesseract';
import type { TesseractApi, TesseractIterator } from './tesseractCore';

/**
 * One Tesseract with its language loaded, reading pictures one after the other: LSTM engine only,
 * a picture as one block of text (page segmentation mode 6). Synchronous, and the same in a worker
 * and in Node.
 *
 * The values of Tesseract's public enums are written out here: the module's own constants
 * (`PSM_SINGLE_BLOCK` …) are never set, because its glue registers them for a start that has
 * already happened.
 */

const OEM_LSTM_ONLY = 1;
const PSM_AUTO = 3;
const PSM_SINGLE_BLOCK = 6;
const PSM_SINGLE_LINE = 7;
const RIL_TEXTLINE = 2;
const RIL_WORD = 3;
const WHITELIST = 'tessedit_char_whitelist';
/** A pixel darker than this may be ink; a picture without one holds no text. */
const INK_BELOW = 128;

/** What a number of a statblock may consist of: digits, signs, a die's `d`, brackets and separators. */
export const DIGIT_CHARACTERS = '0123456789+-−()d,/ ';

const utf8 = new TextDecoder();

export class OcrSession {
  private readonly api: TesseractApi;
  private ended = false;

  constructor(private readonly runtime: TesseractRuntime, model: OcrModel) {
    const { core, log } = runtime;
    const file = `/${model.fileName}`;
    core.FS.writeFile(file, model.bytes);
    this.api = new core.TessBaseAPI();
    const status = this.api.Init('/', model.fileName.split('.', 1)[0] ?? '', OEM_LSTM_ONLY);
    // Tesseract keeps the model in its own memory from here on.
    core.FS.unlink(file);
    if (status !== 0) throw new Error(`Tesseract could not load its language data. ${log.join(' ')}`.trim());
    this.api.SetPageSegMode(PSM_SINGLE_BLOCK);
  }

  /** The picture's lines from top to bottom, each with at least one word. */
  recognise(image: GrayImage): OcrLine[] {
    const { api, runtime } = this;
    this.mustBeOpen();
    if (image.width < 1 || image.height < 1 || image.data.length !== image.width * image.height) throw new Error('Not a grey picture of the size it names.');
    const pointer = runtime.core._malloc(image.data.length);
    if (!pointer) throw new Error('Tesseract has no memory left for the picture.');
    // The view is made after the allocation: growing the memory replaces its buffer.
    new Uint8Array(runtime.memory.buffer).set(image.data, pointer);
    api.SetImage(pointer, image.width, image.height, 1, image.width);
    runtime.core._free(pointer);
    try {
      if (api.Recognize(null) !== 0) throw new Error(`Tesseract could not read the picture. ${runtime.log.join(' ')}`.trim());
      return this.lines();
    } finally {
      api.Clear();
    }
  }

  /** A whole page: Tesseract finds its columns and blocks itself (mode 3), where a band is read as one block. */
  recognisePage(image: GrayImage): OcrLine[] {
    this.mustBeOpen();
    this.api.SetPageSegMode(PSM_AUTO);
    try {
      return this.recognise(image);
    } finally {
      this.api.SetPageSegMode(PSM_SINGLE_BLOCK);
    }
  }

  /**
   * A second look at one line that should be a number: read as a single line (mode 7) and only
   * with the characters a number can have.
   */
  recogniseDigits(image: GrayImage): string {
    return this.singleLine(image, DIGIT_CHARACTERS);
  }

  /** A second look at a picture that holds one line of text: read as a single line (mode 7), where a band is read as a block. */
  recogniseLine(image: GrayImage): string {
    return this.singleLine(image, '');
  }

  /** The picture read as one line; with `only`, nothing but those characters is read. */
  private singleLine(image: GrayImage, only: string): string {
    const { api } = this;
    this.mustBeOpen();
    // Told that a picture is one line, Tesseract reads a stroke into an empty one.
    if (!image.data.some((value) => value < INK_BELOW)) return '';
    if (only) api.SetVariable(WHITELIST, only);
    api.SetPageSegMode(PSM_SINGLE_LINE);
    try {
      return this.recognise(image).map((line) => line.text).join(' ');
    } finally {
      if (only) api.SetVariable(WHITELIST, '');
      api.SetPageSegMode(PSM_SINGLE_BLOCK);
    }
  }

  dispose(): void {
    if (this.ended) return;
    this.ended = true;
    this.api.End();
    this.runtime.core.destroy(this.api);
  }

  /** After `dispose` the C++ object behind `api` is gone; nothing may call it. */
  private mustBeOpen(): void {
    if (this.ended) throw new Error('The recogniser was closed.');
  }

  private lines(): OcrLine[] {
    const { core } = this.runtime;
    const iterator = this.api.GetIterator();
    const address = core.getPointer(iterator);
    // A picture without text has no iterator.
    if (!address) return [];
    const lines: OcrLine[] = [];
    let words: OcrWord[] = [];
    try {
      iterator.Begin();
      do {
        if (iterator.IsAtBeginningOf(RIL_TEXTLINE)) {
          words = [];
          lines.push(lineAt(iterator, words));
        }
        const text = this.wordText(address);
        if (text) words.push({ text, confidence: iterator.Confidence(RIL_WORD), ...iterator.getBoundingBox(RIL_WORD) });
      } while (iterator.Next(RIL_WORD));
    } finally {
      core.destroy(iterator);
    }
    return lines.filter((line) => line.words.length).map((line) => ({ ...line, text: line.words.map((word) => word.text).join(' ') }));
  }

  /**
   * The word under the iterator. The module's own `GetUTF8Text` never frees the string Tesseract
   * allocates for it, so the wasm's function is called directly and the string freed here.
   */
  private wordText(iterator: number): string {
    const { core, memory } = this.runtime;
    const start = core._emscripten_bind_ResultIterator_GetUTF8Text_1(iterator, RIL_WORD);
    if (!start) return '';
    const heap = new Uint8Array(memory.buffer);
    let end = start;
    while (heap[end]) end++;
    const text = utf8.decode(heap.subarray(start, end));
    core._free(start);
    return text.trim();
  }
}

function lineAt(iterator: TesseractIterator, words: OcrWord[]): OcrLine {
  const box = iterator.getBoundingBox(RIL_TEXTLINE);
  const baseline = iterator.getBaseline(RIL_TEXTLINE);
  // Tesseract gives the baseline as a segment from the line's left end to its right end.
  return { text: '', x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1, baseline: baseline.has_baseline ? baseline.y0 : box.y1, words };
}
