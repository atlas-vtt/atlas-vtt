import type { GrayImage, OcrEngine, OcrLine } from '../scanTypes';

/** An `OcrEngine` that holds something to give back: its workers, or a Tesseract of its own. */
export interface OcrReader extends OcrEngine {
  /**
   * A second look at a crop of one line that should be a number: read as a single line, with only
   * the characters a number can have (`DIGIT_CHARACTERS`). Returns the line's text, or `''`.
   */
  recogniseDigits(image: GrayImage): Promise<string>;
  /**
   * A second look at a crop of one line of text: read as a single line, where a band is read as a
   * block. Returns the line's text, or `''`.
   */
  recogniseLine(image: GrayImage): Promise<string>;
  /** A whole page, its columns and blocks found by the recogniser itself; its lines from top to bottom. */
  recognisePage(image: GrayImage): Promise<OcrLine[]>;
  /** Stops the engine; what it was still asked for is rejected. */
  dispose(): Promise<void>;
}
