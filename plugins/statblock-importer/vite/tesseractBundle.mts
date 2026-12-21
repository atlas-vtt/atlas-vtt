import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import { TESSERACT_GLUE_FILE, TESSERACT_WASM_FILE } from '../src/scan/ocr/tesseractFiles';
import { LANGUAGE_MODEL, readLanguageModel } from './ocrLanguageModel.mts';

/**
 * Two build steps for Tesseract (the npm package `tesseract.js-core`), as for MuPDF:
 *
 * 1. `virtual:asi-ocr-payload` exports Tesseract's unmodified wasm and the language model of
 *    `ocrLanguageModel.mts`, each gzipped and base64-encoded, so the plugin can decode them
 *    without loading anything.
 * 2. Tesseract's Emscripten glue can fetch its wasm over the network, read it with Node's `fs`
 *    and load files lazily with XMLHttpRequest. Atlas hands it the compiled wasm itself
 *    (`instantiateWasm`), so those paths are dead code; they are replaced here by statements that
 *    throw, the Node branch is switched off (a worker in Electron may see `process`), and the
 *    CommonJS export becomes an ES export. Every replacement must match as often as it names, so
 *    an update of the package that changes the glue fails the build.
 */

const VIRTUAL_ID = 'virtual:asi-ocr-payload';
const RESOLVED_ID = `\0${VIRTUAL_ID}`;
const REFUSAL = 'throw new Error("Tesseract reads its code from the bundle only.")';

const require = createRequire(import.meta.url);

function gzipBase64(bytes: Uint8Array): string {
  return gzipSync(bytes, { level: 9 }).toString('base64');
}

interface Replacement {
  readonly find: string | RegExp;
  readonly replace: string;
  /** How often `find` stands in the glue; once unless named. */
  readonly times?: number;
}

const GLUE_REPLACEMENTS: readonly Replacement[] = [
  // Node's fs reader and the browser's XHR/fetch reader: replaced by one function that refuses.
  { find: /if\(ca\)\{var fs=require\("fs"\).*?throw Error\(b\.status\+" : "\+b\.url\);\}\}/s, replace: `ha=ia=()=>{${REFUSAL}};` },
  { find: 'ca="object"==typeof process&&process.versions?.node&&"renderer"!=process.type', replace: 'ca=!1' },
  { find: 'if(ca){var a=require("crypto");return b=>a.randomFillSync(b)}', replace: '' },
  { find: 'fetch(b,{credentials:"same-origin"})', replace: `(()=>{${REFUSAL}})()` },
  // Lazily loaded files (`FS.createLazyFile`, which nothing calls): without the class they ask for, they refuse.
  { find: 'XMLHttpRequest', replace: 'undefined', times: 4 },
  {
    find: 'if(typeof exports==="object"&&typeof module==="object"){module.exports=TesseractCore;module.exports.default=TesseractCore}else if(typeof define==="function"&&define["amd"])define([],()=>TesseractCore);',
    replace: 'export default TesseractCore;',
  },
];

/** Code the patched glue must no longer contain. */
const FORBIDDEN = ['fetch(', 'XMLHttpRequest', 'WebSocket', 'importScripts', 'import(', 'import.meta', 'require(', 'eval(', 'new Function'];

function occurrences(code: string, find: string | RegExp): number {
  return typeof find === 'string' ? code.split(find).length - 1 : (code.match(new RegExp(find.source, `${find.flags.replace('g', '')}g`)) ?? []).length;
}

/** Tesseract's glue as it goes into the worker; throws when the package's glue is not the one the replacements were written for. */
export function patchedGlue(code: string): string {
  let result = code;
  for (const { find, replace, times = 1 } of GLUE_REPLACEMENTS) {
    const found = occurrences(result, find);
    if (found !== times) throw new Error(`tesseract.js-core glue: expected ${times} of ${String(find)}, found ${found}. Check the package update.`);
    result = typeof find === 'string' ? result.split(find).join(replace) : result.replace(find, () => replace);
  }
  const left = FORBIDDEN.filter((needle) => result.includes(needle));
  if (left.length) throw new Error(`tesseract.js-core glue still contains ${left.join(', ')} after patching.`);
  return result;
}

export function tesseractBundle(): Plugin {
  let payload: string | null = null;
  return {
    name: 'asi-tesseract-bundle',
    enforce: 'pre',
    resolveId(id): string | null {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    load(id): string | null {
      if (id !== RESOLVED_ID) return null;
      payload ??= [
        `export const TESSERACT_WASM_GZIP_BASE64 = ${JSON.stringify(gzipBase64(readFileSync(require.resolve(TESSERACT_WASM_FILE))))};`,
        `export const OCR_MODEL_GZIP_BASE64 = ${JSON.stringify(gzipBase64(readLanguageModel()))};`,
        `export const OCR_MODEL_FILE = ${JSON.stringify(LANGUAGE_MODEL.fileName)};`,
      ].join('\n');
      return payload;
    },
    transform(code, id): string | null {
      const file = id.split('?')[0]?.replace(/\\/g, '/') ?? '';
      return file.endsWith(`/${TESSERACT_GLUE_FILE}`) ? patchedGlue(code) : null;
    },
  };
}
