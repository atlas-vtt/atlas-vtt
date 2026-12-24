import type { Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Two build steps for MuPDF:
 *
 * 1. `virtual:asi-mupdf-wasm` exports MuPDF's unmodified wasm, gzipped and base64-encoded, with the
 *    SHA-256 of the original file, so the worker can decode and compile it without loading anything.
 * 2. MuPDF's Emscripten glue can fetch its wasm over the network or read it with Node's `fs`. Atlas
 *    hands it the bytes itself (`instantiateWasm`), so those paths are dead code; they are replaced
 *    here by statements that throw, so the bundle holds no network or file-system code. Every
 *    replacement must match exactly once, so a MuPDF update that changes the glue fails the build.
 */

const VIRTUAL_ID = 'virtual:asi-mupdf-wasm';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const REFUSAL = 'throw new Error("MuPDF reads its code from the bundle only.")';

const require = createRequire(import.meta.url);

export function mupdfDistDir(): string {
  return path.dirname(require.resolve('mupdf'));
}

export interface InlinedWasm {
  readonly base64: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly gzipBytes: number;
}

export function inlinedWasm(): InlinedWasm {
  const wasm = readFileSync(path.join(mupdfDistDir(), 'mupdf-wasm.wasm'));
  const gzip = gzipSync(wasm, { level: 9 });
  return {
    base64: gzip.toString('base64'),
    sha256: createHash('sha256').update(wasm).digest('hex'),
    bytes: wasm.byteLength,
    gzipBytes: gzip.byteLength,
  };
}

interface Replacement {
  readonly find: string | RegExp;
  readonly replace: string;
}

const GLUE_REPLACEMENTS: readonly Replacement[] = [
  { find: 'if(m){const{createRequire:_}=await(import("module"));var o=_(import.meta.url)}', replace: '' },
  { find: 'f=import.meta.url,', replace: 'f="",' },
  // Node's fs reader and the browser's XHR/fetch reader: replaced by one function that refuses.
  { find: /if\(m\)\{var c=o\("fs"\).*?throw new Error\(a\.status\+" : "\+a\.url\)\}\}/s, replace: `p=r=()=>{${REFUSAL}};` },
  { find: 'new URL("mupdf-wasm.wasm",import.meta.url).href', replace: '"mupdf-wasm.wasm"' },
  { find: 'fetch(a,{credentials:"same-origin"})', replace: `(()=>{${REFUSAL}})()` },
];

const MODULE_REPLACEMENTS: readonly Replacement[] = [
  { find: /if \(typeof process !== "undefined" && process\.versions && process\.versions\.node\)\s*node_fs = await import\("node:fs"\);/, replace: '' },
];

/** Code the patched MuPDF files must no longer contain. */
const FORBIDDEN = ['fetch(', 'XMLHttpRequest', 'import(', 'import.meta', 'require('];

function applyReplacements(code: string, replacements: readonly Replacement[], file: string): string {
  let result = code;
  for (const { find, replace } of replacements) {
    const matches = typeof find === 'string' ? result.split(find).length - 1 : (result.match(new RegExp(find.source, `${find.flags}g`)) ?? []).length;
    if (matches !== 1) throw new Error(`mupdf ${file}: expected one match of ${String(find)}, found ${matches}. Check the MuPDF update.`);
    result = typeof find === 'string' ? result.replace(find, () => replace) : result.replace(find, () => replace);
  }
  const left = FORBIDDEN.filter((needle) => result.includes(needle));
  if (left.length) throw new Error(`mupdf ${file} still contains ${left.join(', ')} after patching.`);
  return result;
}

export function mupdfBundle(): Plugin {
  let payload: InlinedWasm | null = null;
  return {
    name: 'asi-mupdf-bundle',
    enforce: 'pre',
    resolveId(id): string | null {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id): string | null {
      if (id !== RESOLVED_ID) return null;
      payload ??= inlinedWasm();
      return [
        `export const MUPDF_WASM_GZIP_BASE64 = ${JSON.stringify(payload.base64)};`,
        `export const MUPDF_WASM_SHA256 = ${JSON.stringify(payload.sha256)};`,
        `export const MUPDF_WASM_BYTES = ${payload.bytes};`,
      ].join('\n');
    },
    transform(code, id): string | null {
      const file = id.split('?')[0]?.replace(/\\/g, '/') ?? '';
      if (file.endsWith('/mupdf/dist/mupdf-wasm.js')) return applyReplacements(code, GLUE_REPLACEMENTS, 'mupdf-wasm.js');
      if (file.endsWith('/mupdf/dist/mupdf.js')) return applyReplacements(code, MODULE_REPLACEMENTS, 'mupdf.js');
      return null;
    },
  };
}
