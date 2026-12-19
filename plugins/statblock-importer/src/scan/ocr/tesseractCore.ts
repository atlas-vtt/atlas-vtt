/**
 * What the reader uses of `tesseract.js-core`'s Emscripten module, which ships without types.
 * The names are the module's own (Tesseract's C++ API through Emscripten's WebIDL binder).
 */

export interface TesseractBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface TesseractBaseline extends TesseractBox {
  readonly has_baseline: boolean;
}

export interface TesseractIterator {
  Begin(): void;
  Next(level: number): boolean;
  IsAtBeginningOf(level: number): boolean;
  Confidence(level: number): number;
  getBoundingBox(level: number): TesseractBox;
  getBaseline(level: number): TesseractBaseline;
}

export interface TesseractApi {
  /** 0 when the language data was loaded. */
  Init(dataPath: string, language: string, engineMode: number): number;
  SetPageSegMode(mode: number): void;
  SetVariable(name: string, value: string): boolean;
  /** Copies the pixels: the memory at `pointer` may be freed right after. */
  SetImage(pointer: number, width: number, height: number, bytesPerPixel: number, bytesPerLine: number): void;
  /** 0 when the picture was read. */
  Recognize(monitor: null): number;
  GetIterator(): TesseractIterator;
  /** Frees the picture and what was recognised in it. */
  Clear(): void;
  End(): void;
}

export interface TesseractCore {
  readonly TessBaseAPI: new () => TesseractApi;
  readonly FS: {
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
  };
  _malloc(bytes: number): number;
  _free(pointer: number): void;
  /** Deletes the C++ object behind a wrapper. */
  destroy(wrapper: object): void;
  /** The address of the C++ object behind a wrapper; 0 for none. */
  getPointer(wrapper: object): number;
  /** `ResultIterator::GetUTF8Text` as the wasm exports it: the address of a new C string. */
  _emscripten_bind_ResultIterator_GetUTF8Text_1(iterator: number, level: number): number;
}

export interface TesseractCoreOptions {
  print(text: string): void;
  printErr(text: string): void;
  instantiateWasm(imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void): object;
}

export type TesseractCoreFactory = (options: TesseractCoreOptions) => Promise<TesseractCore>;
