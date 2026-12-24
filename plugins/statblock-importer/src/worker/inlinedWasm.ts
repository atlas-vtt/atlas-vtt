import type * as ZlibModule from 'node:zlib';
import { MUPDF_WASM_GZIP_BASE64 } from 'virtual:asi-mupdf-wasm';

function nodeZlib(): typeof ZlibModule | null {
  if (typeof process === 'undefined' || typeof process.getBuiltinModule !== 'function') return null;
  return process.getBuiltinModule('node:zlib') ?? null;
}

function decodeBase64Browser(base64: string): Uint8Array<ArrayBuffer> {
  const fromBase64: unknown = Reflect.get(Uint8Array, 'fromBase64');
  if (typeof fromBase64 === 'function') {
    return (fromBase64 as (input: string) => Uint8Array<ArrayBuffer>)(base64);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Decodes MuPDF's wasm from the copy inlined in the bundle: base64, then gzip. */
export async function inlinedWasm(): Promise<Uint8Array<ArrayBuffer> | ArrayBuffer> {
  const zlib = nodeZlib();
  if (zlib && typeof Buffer !== 'undefined') {
    const gzip = Buffer.from(MUPDF_WASM_GZIP_BASE64, 'base64');
    return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
      zlib.gunzip(gzip, (error, result) => {
        if (error) reject(error);
        else resolve(new Uint8Array(result.buffer, result.byteOffset, result.byteLength));
      });
    });
  }
  const gzip = decodeBase64Browser(MUPDF_WASM_GZIP_BASE64);
  const stream = new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}
