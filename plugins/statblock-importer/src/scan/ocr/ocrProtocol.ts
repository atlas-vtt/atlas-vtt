import type { GrayImage, OcrLine } from '../scanTypes';

/** What the pool and an OCR worker say to each other. A worker runs one request at a time. */

/** Language data as a file of Tesseract's data folder; the name before its first dot is the language's code. */
export interface OcrModel {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export type OcrRequest =
  /** The first request: the compiled Tesseract and the language model, both decoded once by the pool. */
  | { readonly kind: 'start'; readonly wasm: WebAssembly.Module; readonly model: OcrModel }
  | { readonly kind: 'lines'; readonly image: GrayImage }
  /** A whole page, its columns found by the recogniser. */
  | { readonly kind: 'page'; readonly image: GrayImage }
  | { readonly kind: 'digits'; readonly image: GrayImage }
  /** One line of text, read as a single line where a band is read as a block. */
  | { readonly kind: 'line'; readonly image: GrayImage };

export interface OcrRequestMessage {
  readonly id: number;
  readonly request: OcrRequest;
}

export type OcrAnswer =
  | { readonly kind: 'start' }
  | { readonly kind: 'lines'; readonly lines: OcrLine[] }
  | { readonly kind: 'page'; readonly lines: OcrLine[] }
  | { readonly kind: 'digits'; readonly text: string }
  | { readonly kind: 'line'; readonly text: string };

export type OcrResponseMessage =
  | { readonly id: number; readonly ok: true; readonly answer: OcrAnswer }
  | { readonly id: number; readonly ok: false; readonly message: string };
