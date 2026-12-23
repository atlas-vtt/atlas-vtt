// Browser-only JSZip declarations: mirrors vite/desktop-dependencies.mts, which strips Node
// streams from JSZip for Obsidian mobile, and avoids pulling @types/node into the plugin program.

interface JSZipSupport {
  arraybuffer: boolean;
  uint8array: boolean;
  blob: boolean;
  nodebuffer: boolean;
}

type Compression = 'STORE' | 'DEFLATE';

interface CompressionOptions {
  level: number;
}

interface InputByType {
  base64: string;
  string: string;
  text: string;
  binarystring: string;
  array: number[];
  uint8array: Uint8Array;
  arraybuffer: ArrayBuffer;
  blob: Blob;
}

interface OutputByType {
  base64: string;
  string: string;
  text: string;
  binarystring: string;
  array: number[];
  uint8array: Uint8Array;
  arraybuffer: ArrayBuffer;
  blob: Blob;
}

type InputFileFormat = InputByType[keyof InputByType] | Promise<InputByType[keyof InputByType]>;

declare namespace JSZip {
  type InputType = keyof InputByType;
  type OutputType = keyof OutputByType;

  interface JSZipMetadata {
    percent: number;
    currentFile: string | null;
  }

  type OnUpdateCallback = (metadata: JSZipMetadata) => void;

  interface JSZipObject {
    name: string;
    unsafeOriginalName?: string;
    dir: boolean;
    date: Date;
    comment: string;
    unixPermissions: number | string | null;
    dosPermissions: number | null;
    options: JSZipObjectOptions;
    async<T extends OutputType>(type: T, onUpdate?: OnUpdateCallback): Promise<OutputByType[T]>;
  }

  interface JSZipFileOptions {
    base64?: boolean;
    binary?: boolean;
    date?: Date;
    compression?: Compression;
    compressionOptions?: null | CompressionOptions;
    comment?: string;
    optimizedBinaryString?: boolean;
    createFolders?: boolean;
    dir?: boolean;
    dosPermissions?: number | null;
    unixPermissions?: number | string | null;
  }

  interface JSZipObjectOptions {
    compression: Compression;
  }

  interface JSZipGeneratorOptions<T extends OutputType = OutputType> {
    compression?: Compression;
    compressionOptions?: null | CompressionOptions;
    type?: T;
    comment?: string;
    mimeType?: string;
    encodeFileName?(filename: string): string;
    streamFiles?: boolean;
    platform?: 'DOS' | 'UNIX';
  }

  interface JSZipLoadOptions {
    base64?: boolean;
    checkCRC32?: boolean;
    optimizedBinaryString?: boolean;
    createFolders?: boolean;
    decodeFileName?: (bytes: string[] | Uint8Array) => string;
  }

  interface JSZipDefaults {
    base64: boolean;
    binary: boolean;
    dir: boolean;
    createFolders: boolean;
    date: Date | null;
    compression: Compression | null;
    compressionOptions: CompressionOptions | null;
    comment: string | null;
    unixPermissions: number | string | null;
    dosPermissions: number | null;
  }

  type DataEventCallback<T> = (dataChunk: T, metadata: JSZipMetadata) => void;
  type EndEventCallback = () => void;
  type ErrorEventCallback = (error: Error) => void;

  interface JSZipStreamHelper<T> {
    on(event: 'data', callback: DataEventCallback<T>): this;
    on(event: 'end', callback: EndEventCallback): this;
    on(event: 'error', callback: ErrorEventCallback): this;
    accumulate(updateCallback?: (metadata: JSZipMetadata) => void): Promise<T>;
    resume(): this;
    pause(): this;
  }
}

interface JSZip {
  files: { [key: string]: JSZip.JSZipObject };
  file(path: string): JSZip.JSZipObject | null;
  file(path: RegExp): JSZip.JSZipObject[];
  file<T extends JSZip.InputType>(path: string, data: InputByType[T] | Promise<InputByType[T]>, options?: JSZip.JSZipFileOptions): this;
  file(path: string, data: null, options?: JSZip.JSZipFileOptions & { dir: true }): this;
  folder(name: string): JSZip | null;
  folder(name: RegExp): JSZip.JSZipObject[];
  forEach(callback: (relativePath: string, file: JSZip.JSZipObject) => void): void;
  filter(predicate: (relativePath: string, file: JSZip.JSZipObject) => boolean): JSZip.JSZipObject[];
  remove(path: string): JSZip;
  generateAsync<T extends JSZip.OutputType>(options?: JSZip.JSZipGeneratorOptions<T>, onUpdate?: JSZip.OnUpdateCallback): Promise<OutputByType[T]>;
  generateInternalStream<T extends JSZip.OutputType>(options?: JSZip.JSZipGeneratorOptions<T>): JSZip.JSZipStreamHelper<OutputByType[T]>;
  loadAsync(data: InputFileFormat, options?: JSZip.JSZipLoadOptions): Promise<JSZip>;
  new (): this;
  (): JSZip;
  prototype: JSZip;
  support: JSZipSupport;
  defaults: JSZip.JSZipDefaults;
  external: {
    Promise: PromiseConstructorLike;
  };
  version: string;
}

declare var JSZip: JSZip;

export = JSZip;
